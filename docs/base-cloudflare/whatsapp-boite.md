# Les messages WhatsApp reçus mais pas encore traités : où ils peuvent se perdre, et la boîte durable

Étude du 02.12.2026, faite sur le code de `main` (`1c0a70a6`), à la suite de [perte-acquittee.md](perte-acquittee.md) (section 3.2). Rien n'est codé ni déployé.

## 1. Le chemin d'un message

1. Meta envoie le webhook à la porte. La porte répond 200 à Meta tout de suite, puis transmet le webhook à l'objet du client sous `waitUntil` (`porte/src/index.js`, `transmettreWebhook`).
2. L'objet (`AgentClient.fetch`, `porte/src/agent.js:1349-1373`) garde le webhook dans son stockage durable (`webhooks`) dans trois cas : la cellule est gelée, le conteneur ne tourne pas, ou la transmission lève une erreur. Il le rejoue ensuite par son alarme. Dans tous les autres cas, il transmet le webhook au noyau et ne garde rien.
3. Le noyau (`POST /whatsapp`, `noyau/app.py:579-621`) lit chaque message et marque son identifiant comme vu dans la base (`deja.nouveau`, table `megga_vus`, `noyau/stockage.py:2606`). Il range le message en mémoire (`conversations.recevoir`, `noyau/tour.py:193`), puis répond « reçu ».
4. Le tour part 2,5 s plus tard (le regroupement, `attente`), avec les messages arrivés entre-temps (`_attendre`, `noyau/tour.py:201`). Le message entre dans le fil en tâche de fond (`_noter_fil`, `noyau/tour.py:627-629`), puis la réponse part (`_ecrire`).

## 2. La fenêtre de perte

Entre l'étape 3 et la fin du tour, le message n'existe qu'en mémoire du noyau. La porte ne l'a pas gardé, puisque le noyau a répondu. Meta ne le renverra pas, puisque la porte lui a répondu 200. Et s'il le renvoyait, `megga_vus` l'écarterait comme doublon. Si le processus du noyau meurt dans cette fenêtre, le message est perdu, et la personne n'a jamais de réponse. Rien ne le signale.

La fenêtre dure de 2,5 s (le regroupement) à la durée d'un tour, souvent plusieurs secondes et parfois plus d'une minute (outils, modèle lent). Elle s'ouvre à chaque message, pas seulement aux déploiements.

Ce qui la ferme aujourd'hui, c'est l'arrêt doux : sous SIGTERM, le noyau laisse finir ses tours, jusqu'à `delai_vider` (100 s) sur Neon, et 15 s sous l'option B (`noyau/app.py:272`, `466-475`). La perte demande donc l'un de ces cas :
- le processus meurt sans SIGTERM : plantage, mémoire épuisée, machine perdue ;
- la plateforme tue le conteneur (SIGKILL) avant la fin du tour ;
- un tour dure plus que le délai de l'arrêt.

**Ce qui n'est pas établi.** On ne sait pas si la plateforme envoie SIGTERM à un « remplacer », ni combien de temps elle attend avant SIGKILL. La documentation dit SIGTERM, puis SIGKILL au plus 15 minutes plus tard (R45). Mais au banc, le 02.12.2026, onze tours du passage B ont reçu « Network connection lost » alors que le noyau les avait écrits, ce qui ressemble à une coupure brutale (estimé). La ligne `amorce_signal`, en production depuis le 02.12.2026 (PR 345), le dira pour l'option B. Sur Neon, aucune ligne ne le dit encore.

Indépendamment des déploiements, un plantage ou un manque de mémoire du noyau perd tous les messages de la fenêtre, sur Neon comme sous l'option B. C'est la raison principale de corriger, quoi que dise la mesure.

## 3. Les remèdes

| Remède | Ce qu'il couvre | Coût | Risque |
|---|---|---|---|
| **A. La boîte durable du noyau** (recommandé) | tout : plantage, SIGKILL, tour trop long, « remplacer » | une écriture de plus par message, dans la transaction qui marque déjà l'identifiant comme vu ; un effacement par tour | une réponse en double si le processus meurt entre l'envoi de la réponse et l'effacement de la boîte |
| B. La porte garde le webhook jusqu'à l'accusé de traitement | tout | un rappel du noyau vers l'objet à la fin de chaque tour, un état de plus dans l'objet | deux composants à changer ensemble ; le rejeu bute sur `megga_vus`, qu'il faudrait revoir |
| C. Geler, remplacer, dégeler | les « remplacer » seulement | aucune latence ; une procédure à chaque déploiement, et la coupure couvre tout le flux, construction de l'image comprise (de 1 min 49 à 2 min 25 sur la console le 01.12.2026, `deroules.md`, section 13) | ne couvre ni un plantage ni un arrêt par la plateforme |
| D. Garder aussi le webhook quand le noyau répond 5xx | un noyau qui répond mais échoue | quelques lignes dans `AgentClient.fetch` | un rejeu possible d'un message déjà marqué vu, que `megga_vus` écarterait : à combiner avec A |

### A en détail

- Dans la même transaction que l'insertion dans `megga_vus`, le noyau écrit le message dans une table `megga_entrants` : son identifiant, la personne, le rôle, le message (les champs de `Entrant`, en JSON) et l'heure. Il répond « reçu » seulement après.
- À la fin du tour, une fois la réponse partie, il efface les lignes des messages de ce tour.
- Au démarrage, il relit les lignes restantes encore fraîches (moins de 24 h, `FENETRE_S`, la fenêtre où WhatsApp permet de répondre) et les remet dans la boîte en mémoire, comme si elles venaient d'arriver. Les lignes plus vieilles sont effacées et journalisées.
- L'effacement d'une personne (`noyau/effacement.py`) efface aussi ses lignes de `megga_entrants`.
- L'ordre choisi est « envoyer, puis effacer » : en cas de mort entre les deux, la personne reçoit deux fois la même réponse. Une réponse en double vaut mieux qu'un message sans réponse.

Sous l'option B, la ligne ne compte qu'une fois recopiée (environ 1 à 2 s, le RPO de README 2.2). La fenêtre passe donc de la durée d'un tour à celle d'une recopie. Sur Neon, elle disparaît. Les clients et l'atelier sont sur l'option B depuis le 30.11.2026 (lu en production le 02.12.2026) : c'est donc la recopie qui borne la fenêtre chez eux.

Pour le coût en latence, l'écriture se fait dans la transaction de `megga_vus`, qui existe déjà : sur Neon, une instruction de plus dans le même aller-retour ; sous l'option B, une écriture SQLite locale. Je l'estime à quelques millisecondes ; c'est à mesurer.

Pour les essais : un noyau tué entre « reçu » et la réponse, puis relancé, doit répondre au message. Un message effacé (effacement d'une personne) ne doit jamais revenir. Un message vieux de plus de 24 h ne doit pas être rejoué.

## 4. Ce que Julien doit décider

1. Coder la boîte durable (A), avec D en même temps. Mon estimation : une PR dans le noyau (`noyau/app.py`, `noyau/tour.py`, `noyau/stockage.py`, `noyau/effacement.py`), plus quelques lignes dans la porte pour D, et une relecture.
2. En attendant, faire les « remplacer » en « geler, remplacer, dégeler » (C) ou non. Avec C, la coupure couvre tout le flux, construction comprise, et elle ne protège que les déploiements.
3. L'ordre « envoyer, puis effacer », donc une réponse en double possible plutôt qu'une perte.
