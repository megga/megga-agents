# Trois alertes proposées : le relais en panne, un plafond de dépense atteint, un conteneur qui ne dort pas

Écrit le 09.12.2026 (plan de Thomas, tâche F3). C'est une proposition, sauf une première part de l'alerte 2, codée le 25.12.2026 (« Ce qui est codé », § 2) : le reste n'est pas branché, aucun réglage de production n'est changé. Chaque alerte part d'un signal qui existe déjà dans le code, quand il existe ; ce qui manque pour l'envoyer est dit à part, avec l'endroit où l'écrire.

Pour chaque alerte : ce qu'elle veut dire, les signaux, le seuil, ce qui manque, quoi faire quand elle sonne, et comment l'essayer sans la production. Les gestes d'arrêt sont ceux de [clone-agent/22-incidents-et-signalement.md](clone-agent/22-incidents-et-signalement.md), § 3 : ne rien effacer, tout noter (heure, geste, version) dans la note d'incident.

## Où les alertes partent aujourd'hui

- **Les agents d'entreprise** ont une chaîne complète : toutes les 5 minutes, le déclencheur de la porte (`porte/wrangler.jsonc`, `*/5 * * * *`) demande à l'atelier d'évaluer ses règles (`atelier/alertes.py`) sur le relevé chiffré de chaque client, et un e-mail ou un message Slack part au changement d'état, puis en rappel. Une alerte nouvelle s'y ajoute par une mesure (`MESURES` et `mesurer`) et une règle. Depuis le 25.12.2026, `credit_epuise` dit qu'un fournisseur de modèles n'a plus de crédit, ou a atteint son plafond de dépense, pour ce client : le secours répond à sa place, et il faut recharger. Elle est proposée d'office ; là où des règles sont déjà enregistrées, elle s'ajoute à la main.
- **Le clone** a deux alertes internes, à l'adresse `ALERTES_A` de sa porte : une application qui échoue trop (les mesures de nuit, `clone/src/titulaire/mesures.ts`) et l'alerte de service (`clone/src/porte/alerte-service.ts`, § 2). **Tant que `ALERTES_A` n'est pas posée, aucun e-mail ne part** : la ligne de journal `alerte` seule. Sa passerelle (`megga-clone-passerelle`) et son relais (`megga-clone-relais`) n'ont pas de déclencheur. Ce qui existe aussi : le relevé chiffré `GET /interne/releves` (clé d'administration, lu à la main), et les journaux sans contenu des trois Workers (`observability` allumé, journaux d'invocation éteints), lus par `wrangler tail` ou dans le tableau de bord.

Les deux premières alertes concernent le clone ; la troisième, les conteneurs des agents d'entreprise.

## 1. Le relais en panne

**Ce qu'elle veut dire.** Le relais est la seule sortie réseau du clone vers les services des titulaires (boîte, agenda, outils tiers, applications à clé). Il n'a pas d'adresse publique : on ne l'atteint que depuis l'instance d'un titulaire, par une liaison de service. En panne, plus aucun mail n'est lu ni envoyé, plus aucun outil n'est appelé, et aucun accès ne peut être retiré chez un fournisseur, chez tous les titulaires à la fois.

Deux pannes sont à distinguer :
- **le relais lui-même** : un déploiement cassé, une liaison absente, une exception qui n'est pas une réponse nommée du relais, un dépassement de ressources ;
- **un fournisseur derrière lui** (une messagerie, un serveur d'outils) : le relais marche, mais il ne reçoit que des erreurs.

**Les signaux qui existent.**
- Le journal du relais : une ligne `{"relais": "<genre>", "statut": <code>}` après la réponse d'un fournisseur, pour la boîte, l'agenda, les outils tiers et les connexions. Un délai dépassé ou une coupure réseau n'en laisse aucune pour la plupart des genres : l'erreur part avant la ligne (`clone/relais/src/index.ts`, `microsoft.ts`, `mcp.ts`) ; seuls la connexion et le retrait des outils, et la révocation, écrivent un statut 0. Les applications à clé écrivent `{"relais": "application", ..., "issue"}`, sans statut (`applications.ts`).
- Les compteurs de l'instance, dans le relevé : la panne de la lecture des sources (`src/titulaire/echeances.ts`, qui compte aussi un accès refusé), `<genre>_en_panne` pour une échéance reprise une heure plus tard (`instance.ts`, `reprendre`), et `revocations_en_attente` (`comptes.ts`). Ce sont des totaux sans heure.
- Les métriques des Workers de Cloudflare comptent, par Worker, les requêtes et leur issue. Le relais lève aussi pour des refus ordinaires (un accès refusé, un 404) : si une méthode qui lève compte comme exception, ce qui reste à vérifier sur le banc, le taux d'exceptions seul mêle la panne et le refus.

**Le seuil proposé.** Après un échec, l'instance repousse la lecture d'une heure : pendant une panne, il n'y a presque plus d'appels, et une fenêtre courte se viderait d'elle-même. D'où :
- Alerte « relais » : au moins 3 appels au relais en échec sans réponse nommée, chez au moins 2 titulaires, dans l'heure. Rétablie seulement quand un appel réussi est vu après le dernier échec, jamais par le seul silence.
- Avertissement « fournisseur » : dans l'heure, au moins 10 appels d'un même genre et plus de la moitié en échec (statut 0 ou 5xx), une fois la ligne du `catch` écrite (point 3 ci-dessous).

**Ce qui manque.**
1. Une enveloppe unique de **tous** les appels à `env.RELAIS` : `src/titulaire/boite.ts`, `tiers.ts`, mais aussi `comptes.ts` (le renouvellement du jeton, qui précède chaque lecture, et les révocations) et `instance.ts` (le lien, l'échange, la révocation à l'effacement). Les révocations qui avalent l'erreur (`.catch(() => false)`) passent aussi par elle.
2. Le classement de l'échec, dans l'enveloppe : « relais injoignable » pour toute erreur qui n'est pas un message connu du relais (la liste des messages nommés existe déjà, `clone/src/index.ts`, vers la ligne 1125), « fournisseur » pour les messages d'indisponibilité nommés. Mieux, à terme : un code d'erreur typé rendu par le relais plutôt qu'un classement sur le libellé. L'enveloppe ne garde que le genre de l'échec et l'heure, jamais le texte de l'erreur, un identifiant, un jeton ni une adresse.
3. Dans le relais, la ligne `{"relais": "<genre>", "statut": 0}` écrite aussi dans le `catch` du `fetch`, avant de lever, pour que les délais et les coupures se voient.
4. L'heure du dernier échec et du dernier succès, à côté des compteurs (aujourd'hui des totaux sans heure, `magasin.ts`) : une fenêtre se calcule sur des heures, pas sur des totaux.
5. Un lieu d'évaluation pour le clone (voir « Ce qui manque à toutes », plus bas).

**Quand elle sonne.** Regarder la dernière version déployée du relais (`wrangler deployments list`). Si la panne suit un déploiement, le retour à la version d'avant (`wrangler rollback`, ou le workflow « déployer le clone » sur le commit d'avant) se fait seulement après avoir vérifié qu'elle ne retire pas un correctif de sécurité et qu'elle parle encore à la porte en service (le contrat d'appel du relais) ; noter l'heure et la version dans la note d'incident. Si c'est un fournisseur, rien à couper : la lecture des sources reprend seule une heure plus tard, et l'état du fournisseur se lit sur sa page publique. Gravité S2 au moins (doc 22, § 1) : en plus de la boîte, les révocations restent en attente, donc un accès qu'un titulaire a retiré reste ouvert chez le fournisseur.

**L'essayer sans la production.** Le banc local du clone (`clone/e2e/demarrer.sh`) lance la porte, la passerelle et le relais dans un seul `wrangler dev`, avec un faux fournisseur à part. Panne du relais : relancer le banc sans la configuration du relais (`-c e2e/relais.jsonc`), la liaison échoue. Panne d'un fournisseur : arrêter le faux fournisseur. Dans les deux cas, le bon compteur monte, et l'alerte ne se rétablit qu'au premier appel réussi.

## 2. Un plafond de dépense atteint

**Ce qu'elle veut dire.** La passerelle du clone tient une trésorerie par fournisseur de modèles (`clone/passerelle/src/tresorerie.ts`) : la dépense du jour (jour UTC) et les appels réservés. Chaque appel réserve son coût le plus haut ; s'il dépasse le plafond du jour (`PLAFOND_JOUR_*` dans `clone/passerelle/wrangler.jsonc`), il est refusé. Les titulaires gratuits n'ont droit, à eux tous, qu'à une part de chaque plafond (`PART_GRATUIT`, 0,3 par défaut), tenue dans une caisse à part (`<fournisseur>:gratuit`).
- Un fournisseur extérieur au plafond : la tâche passe aux modèles maison, moins bons. Le journal de la passerelle note `"motif": "plafond-fournisseur"`.
- Les modèles maison au plafond : rien ne part, le tour finit en erreur. Le journal note `"motif": "plafond-maison"`.
- Une trésorerie injoignable à la lecture vaut un plafond atteint (`tresorerie-injoignable` avec `"temps": "lecture"` ; avec `"temps": "ecriture"`, c'est un règlement en échec, pas un refus).

Le plafond protège la facture, mais l'atteindre veut dire que des titulaires payants sont moins bien servis, ou plus servis du tout : MEGGA doit le savoir dans l'heure, pas le lendemain. La part des gratuits épuisée, elle, est un fonctionnement voulu : les payants restent servis.

**Ce qui est codé (25.12.2026).** Toutes les 5 minutes (`CRON_ALERTES`), la porte lit `depenses()` sur la passerelle, sans réveiller aucune instance. Une alerte part au plus une fois par jour UTC et par signal (`alertes_envoyees`, zone `service`) :
- `depense-<fournisseur>` et `depense-<fournisseur>-gratuit` : la dépense du jour et les réservations passent 80 % du plafond de la caisse. La caisse des gratuits a la sienne : tant que tous les comptes sont gratuits, c'est elle qui s'épuise la première. Un plafond à 0 ne sonne pas ;
- `caisse-illisible-<fournisseur>` et `caisse-illisible-<fournisseur>-gratuit` : cette caisse n'a pas répondu à trois lectures de suite ; les autres sont lues et surveillées comme d'habitude ;
- `passerelle-injoignable` : trois lectures de suite sans réponse, à 10 secondes d'écart. Une lecture qui dure plus de 10 secondes compte comme sans réponse.

Un e-mail refusé à l'envoi repart au passage suivant ; un e-mail accepté ne repart pas de la journée.

Elle ne dit ni le premier refus, ni le rétablissement, ni une série d'erreurs dans les tours ou à la porte : voir « Ce qui manque ».

**Les signaux qui existent.**
- La ligne `{"passerelle": "tour", ..., "titulaire", "motif", "cout"}` de chaque tour, et `{"passerelle": "decrire", "refus": "plafond"}` pour une image décrite.
- `Tresorerie.etat()` rend la dépense et les réservations du jour ; `depenses()` la lit pour chaque caisse, avec son plafond, et marque `illisible` celle qui ne répond pas.
- Le motif `plafond-fournisseur` est le même que la caisse refusée soit celle du fournisseur ou celle des gratuits (`reserverSur`, `tresorerie.ts`) : tel quel, il ne permet pas l'alerte.
- Deux refus ne laissent aucune trace : la montée au palier supérieur refusée au plafond finit en `"arret": "erreur"` sans motif, et `vecteurs()` lève « plafond des modèles maison atteint » sans ligne.
- Côté agents d'entreprise, la règle « Plafond du jour atteint » existe déjà (`atelier/alertes.py`, mesure `plafond`, proposée par défaut) : elle compte le plafond par client du noyau, pas celui de la passerelle du clone.

**Le seuil proposé.**
- Avertissement : la dépense du jour d'un fournisseur passe 80 % de son plafond.
- Alerte : un premier refus de la caisse d'un fournisseur dans la journée (pas de sa caisse des gratuits), ou une trésorerie injoignable à la lecture. Le refus des modèles maison est le plus grave : plus aucun tour ne répond.
- Information, sans alerte : la part des gratuits épuisée.
- Rétablie au changement de jour UTC (la trésorerie repart de zéro), ou quand le plafond est relevé.
- Un plafond mis à 0 par le levier « plus rien vers l'extérieur » (doc 22, § 3) fait sonner l'alerte : la règle se met en pause avec le levier, et la pause est notée dans la note d'incident.

**Ce qui manque.**
1. Le refus des gratuits distingué de celui du fournisseur : un motif à part (par exemple `plafond-gratuits`), ou la caisse refusée rendue par `reserverSur`.
2. Une ligne de journal pour les deux refus muets (la montée refusée, `vecteurs()`).
3. Fait le 25.12.2026 : la méthode de lecture `depenses()` de la passerelle, sans paramètre, sans titulaire, sans aucun moyen de changer un plafond. Toute instance qui tient la liaison `PASSERELLE` peut l'appeler : à dire à sa relecture.
4. L'heure du premier refus du jour, retenue dans la trésorerie, pour que l'alerte ne dépende pas de la lecture des journaux.
5. Fait le 25.12.2026 : le lieu d'évaluation, le déclencheur de la porte (façon A, plus bas).

**Quand elle sonne.** Chercher qui dépense dans le journal de la passerelle (`wrangler tail megga-clone-passerelle`, lignes `tour`, champs `titulaire` et `cout`), pas dans le relevé : `GET /interne/releves` ne lit que les 50 titulaires actifs les plus anciens, et ses coûts sont cumulés depuis la naissance, pas ceux du jour. Une boucle d'un seul clone se coupe (`POST /interne/admin/couper`). Une hausse générale se règle en relevant le plafond, par un déploiement de la passerelle : c'est une décision de dépense, à prendre par Thomas et Julien. Ne jamais relever un plafond pour faire taire l'alerte sans avoir lu la cause.

**L'essayer sans la production.** Les plafonds des essais et du banc local sont des variables (`clone/vitest.config.ts`, `clone/e2e/passerelle.jsonc`) ; un essai peut donc les baisser. Sur le banc local : `PLAFOND_JOUR_MAISON` à 0 donne `plafond-maison` au premier tour ; un plafond extérieur bas donne `plafond-fournisseur` puis la bascule vers les modèles maison ; une part des gratuits à 0 avec un titulaire gratuit ne doit faire sonner que l'information.

## 3. Un conteneur qui ne dort pas

**Ce qu'elle veut dire.** Depuis la PR #382 (pas encore fusionnée au 09.12.2026), le conteneur d'un client d'entreprise s'arrête après 15 minutes sans activité (`SOMMEIL_MS`, `porte/src/agent.js`). L'activité (`activite_le`) est notée à chaque requête à l'objet du client qui n'est pas refusée, pas seulement à chaque tour. Un rappel échu, un webhook gardé ou l'export du jour le rallument ; après l'export, l'alarme suivante le rendort (`VEILLE_MS`, 4 minutes ; l'export lui-même a 10 minutes au plus, `EXPORT_MS`). Un conteneur qui reste allumé des heures sans activité coûte comme avant la PR (environ 8 $ par mois et par client, d'après la PR) et dit que le sommeil ne marche pas : une alarme perdue, un rappel qui revient sans cesse, un arrêt doux en échec.

**Les signaux qui existent, et leur limite.** Le relevé rangé par la porte (`etatRange`, `porte/src/releves.js`) porte, par client, `demarre` et `derniere_activite` (l'heure du dernier tour dans la fenêtre du relevé, vide sans tour, `noyau/suivi.py`). Avec #382, `signalerSommeil` écrit `demarre: false, endormi: true`. Mais dans #382, `endormir()` appelle `signalerSommeil` après l'arrêt doux sans regarder s'il a réussi, et aussi quand l'export vient de rallumer le conteneur : un conteneur dont l'arrêt a échoué est rangé « endormi ». Tel quel, aucun de ces champs ne voit la panne visée.

**Le seuil proposé.** Alerte quand le conteneur d'un client tourne vraiment et que sa dernière activité (`activite_le`, pas le dernier tour) date de plus d'une heure : 15 minutes de sommeil, 10 minutes d'export au plus, 4 minutes de veille, et une marge large pour les rappels. Avec un rappel par jour (`rappel_heures` 24) : une alerte de coût, pas une urgence. Hors de la règle de production : la console (toujours allumée, D5) et le banc.

**Ce qui manque.**
1. Dans #382 (ou juste après sa fusion) : `endormi: true` écrit seulement si le conteneur est arrêté après l'arrêt doux (`!c.running`), sinon une panne en cours rangée (par exemple `sommeil_en_echec`) qui alimente déjà la mesure `pannes_en_cours` existante.
2. Dans `etatRange` : `activite_le`, et l'heure où le conteneur a été vu démarré la première fois, pour un client sans activité du tout.
3. Une mesure `eveille_sans_activite` dans `MESURES` et `mesurer` (`atelier/alertes.py`), en oui ou non. `mesurer` rend « sans données » dès qu'un client n'a pas de relevé (`releve_le` vide) : la nouvelle mesure se place comme `silencieux` et `ecart`, avant ce test, si elle doit juger un client sans relevé.
4. Une règle proposée, en pause tant que #382 n'est pas déployée : sans elle, tous les conteneurs restent allumés et l'alerte sonnerait chez chaque client.

**Quand elle sonne.** D'abord relever ce qui réveille le conteneur (l'alarme, un webhook, un rappel, l'export) dans l'état de l'objet du client, avant tout arrêt : c'est ce qui sert à comprendre. Des webhooks inattendus qui le réveillent sans cesse peuvent être un abus de coût venu de l'extérieur : passer alors au doc 22. Sinon, arrêter le conteneur par l'arrêt doux existant si rien n'est dû, et chercher le rappel ou l'alarme qui revient.

**L'essayer sans la production.** Un essai unitaire de `mesurer` (un client éveillé depuis deux heures sans activité sonne, un client endormi ou actif depuis dix minutes non). Sur le banc de #382 (`p1/alarme`, `p1/etat`, `banc/scenario_sommeil.py`), une option à écrire qui fait échouer l'arrêt doux : la cellule doit alors être rangée en panne, jamais « endormie ».

## Ce qui manque à toutes : le lieu d'évaluation du clone

Le clone n'avait ni déclencheur ni destinataire d'alerte quand ce document a été écrit. La façon A est celle de l'alerte de service (25.12.2026) ; l'adresse de destination reste à poser. Trois façons, de la plus petite à la plus large :

| Façon | Ce qu'il faut | Ce qu'elle ouvre |
|---|---|---|
| **A. Un déclencheur sur la porte du clone** (recommandée) | `triggers.crons` toutes les 5 minutes dans `clone/wrangler.jsonc` ; un module qui lit la passerelle (`depenses()`) et des compteurs rangés, garde l'état de chaque alerte (une table de l'annuaire) et envoie un e-mail par la liaison `COURRIEL` déjà là | rien de public ; une adresse de destination à poser |
| B. L'atelier lit le relevé du clone | une clé d'administration du clone donnée à l'atelier, et une source « clone » dans `atelier/releves.py` | une clé de plus hors du clone, et deux produits liés dans la même chaîne |
| C. Une sonde extérieure | un workflow planifié qui interroge les métriques de Cloudflare | un jeton de lecture du compte dans les secrets d'un dépôt public, exposé à tout workflow mal réglé ; un délai de l'ordre de l'heure |

La façon A garde chaque produit avec ses alertes et n'ajoute aucune clé hors du clone. Trois gardes pour l'écrire :
- **Ne réveiller personne.** `GET /interne/releves` réveille aujourd'hui chaque instance active (50 au plus) ; le déclencheur ne doit pas faire de même toutes les 5 minutes. Il lit des compteurs rangés par les instances elles-mêmes à leur passage (comme la porte des agents d'entreprise range ses relevés dans `etats`), ou des compteurs globaux tenus par la passerelle.
- **Des nombres seulement.** L'e-mail d'alerte ne porte qu'un genre, des nombres et des heures : aucun identifiant de titulaire, aucun texte d'erreur. Qui est touché se cherche ensuite, à la main, dans les journaux.
- **Une destination fixe.** L'adresse est posée par configuration (une variable de la porte), jamais lue dans une donnée de titulaire.

## Ce que cette proposition ne fait pas

- Hors de « Ce qui est codé » (§ 2), rien n'est écrit dans le code : chaque « ce qui manque » est une PR à part, à relire comme les autres (l'enveloppe du relais touche l'instance du clone, la lecture des dépenses touche la passerelle, le sommeil touche la porte : relecture de sécurité pour chacune).
- Aucune alerte n'est branchée sur la production, aucune adresse de destination n'est posée, aucun plafond n'est changé.
- Les alertes de coût du compte Cloudflare dans son ensemble (le budget mensuel) sont hors de ce document : elles se règlent dans le tableau de bord du compte, pas dans le code.
