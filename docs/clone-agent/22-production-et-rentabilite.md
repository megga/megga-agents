# 22. Prêt pour la production, prêt à grandir : l'infrastructure et la rentabilité

Demande de Thomas (25.11.2026) : l'infrastructure de Megga Agents est-elle prête pour la production, et prête à grandir avec le nombre de clients ? Chaque nouveau client doit avoir son instance, et son paiement doit couvrir ses frais de serveurs. Si le client arrête de payer, on réduit ce qu'il coûte. Le modèle de rentabilité doit tenir à tout instant.

Ce fichier dit ce qui est prêt, ce qui manque et dans quel ordre le faire. Il décrit aussi ce que la PR qui l'accompagne ajoute au clone. Rien n'est déployé, aucun compte (Cloudflare, Stripe, Anthropic) n'a été touché : tout réglage en ligne est une marche à suivre pour Julien.

## La réponse courte

| Question | Réponse | En deux mots |
|---|---|---|
| Prêt pour la production ? | **Oui pour la phase 0 gratuite, non pour des payants.** | La phase 0 (Europe, gratuit) attend les points ouverts de [15](15-deploiement.md). Pour des payants, il manque la grille tranchée ([10-tarifs.md](10-tarifs.md), PR #191), le paiement dans la console, le réglage de Stripe, une surveillance et un environnement d'essai en ligne. |
| Prêt à grandir ? | **Oui pour l'architecture, non pour quelques réglages.** | Une instance par titulaire, sans serveur loué : rien ne casse avec le nombre de clients. Mais le plafond fixe de la passerelle (50 $ par jour chez Claude) aurait arrêté tout le monde vers 300 payants : cette PR le fait suivre la recette. Restent les naissances (5 par minute), l'index de l'annuaire, la trésorerie unique. |
| Le paiement couvre-t-il les frais à tout instant ? | **Avant cette PR, non. Après, oui, avec trois réserves.** | Un impayé, une descente d'offre ou un abonnement pris le 28 du mois laissaient un titulaire coûter plus qu'il ne payait. Les réserves : le gratuit et l'essai (bornés, sans recette), les litiges et remboursements (pas encore lus), le délai d'une heure de l'alerte. |

## Le lien paiement et ressources, point par point

| Point | Avant | Après cette PR |
|---|---|---|
| Une instance par nouveau client | **Oui.** Elle naît à l'inscription (la console appelle `/interne/titulaires`), en quelques millisecondes, sans rien provisionner. Elle dort quand elle ne sert pas. | inchangé |
| Le paiement donne l'offre | **Oui**, par `checkout.session.completed` et `invoice.paid`, mais seulement si la facture porte `metadata.titulaire` : un renouvellement ne l'a pas (Stripe met les métadonnées de l'abonnement ailleurs). | Les métadonnées sont lues là où Stripe les met, et le titulaire se retrouve aussi par son client Stripe. |
| Impayé | **Non.** Un paiement refusé ne changeait rien : 400 crédits par mois et 3 $ de dépense par jour continuaient, sans recette. | Le clone passe aux limites du gratuit, garde tout ce qu'il sait, et le titulaire est prévenu une fois. Le paiement rend l'offre. |
| Résiliation | **En partie** : `customer.subscription.deleted` seulement. | Aussi un abonnement passé à `canceled` ou `incomplete_expired`. Un paiement plus ancien qui arrive après la fin ne rend plus l'offre. |
| Rétrogradation | **Non.** | Une descente s'applique tout de suite ; une montée attend la facture payée. |
| Période des crédits | **Calendaire** : un abonné du 28 avait deux mois de crédits en quatre jours pour un paiement. | La période d'un abonné part de son premier paiement, comme sa facture. Le gratuit reste au mois calendaire. |
| Plafond de dépense par offre | **Par jour seulement** (contre une boucle) : 3 $ en Plus, soit jusqu'à 90 $ par mois pour 13 $ de recette. | Un plafond du mois, au plus 85 % de la plus petite recette de l'offre. |
| Plafond global par fournisseur | **Fixe** (50 $ chez Claude, 20 $ en maison par jour) : trop bas pour grandir, sans lien avec la recette. | Le plus grand du plafond fixe et d'une part de la recette du jour des payants (50 % pour Claude, 20 % en maison). |
| Alerte de trésorerie | **Non.** | Chaque heure : la dépense des payants contre leur recette du jour, une ligne de journal en cas de dépassement, et un bilan lisible par la console. |
| Effacement | **À la demande** (titulaire ou console) : instance, base, clé, puis l'annuaire. | inchangé. L'effacement planifié (essai fini, résilié inactif) reste à faire, plus bas. |

## Ce que j'ai regardé

- **Le clone** (`clone/`) : la porte (`src/index.ts`), l'instance par titulaire (`src/titulaire/instance.ts`, `magasin.ts`, `moteur.ts`), le débit, les zones, l'annuaire D1 et ses migrations, la passerelle des modèles et sa trésorerie (`passerelle/src/tresorerie.ts`), les offres (`commun/offres.ts`), `wrangler.jsonc` des trois Workers.
- **Le déploiement** : [15-deploiement.md](15-deploiement.md) et le workflow « déployer le clone » (manuel, depuis `main`, essais puis migrations, passerelle, relais, porte).
- **La console** (branche `megga/console-vitesse`) : aucun écran ni route de paiement pour le clone. Rien ne crée encore de session Stripe pour un titulaire.
- **La plateforme d'agents d'entreprise** : la porte et ses conteneurs (`porte/wrangler.jsonc`, `porte/src/agent.js`), l'atelier et sa facturation Stripe (`atelier/routes_stripe.py`, `forfaits.py`), [docs/deploiement.md](../deploiement.md).
- **Les PR ouvertes** : la nouvelle grille ([PR #191](https://github.com/megga/megga-agents/pull/191) : essai de 14 jours à 50 crédits avec carte, usage seul, dépassement), l'audit de C4 (#196), le mode Learning (#199, doc 20), les essais de C4 (#201, doc 21).

## Ce que la PR ajoute au clone

### 1. Les événements de Stripe

`clone/src/porte/facturation.ts` lit chaque événement et dit ce qu'il fait à l'offre. La règle : **on ne monte qu'après un paiement, on descend tout de suite.**

| Événement | Geste |
|---|---|
| `checkout.session.completed` (payé), `invoice.paid` | l'offre payée ; l'impayé levé. Un paiement pas encore passé (prélèvement SEPA) attend `invoice.paid`. |
| `invoice.payment_failed` d'un abonnement, `customer.subscription.updated` en `past_due` ou `unpaid` | impayé : les limites du gratuit jusqu'au paiement |
| `customer.subscription.updated` en `active` avec une autre offre | une descente tout de suite ; une montée attend sa facture |
| `customer.subscription.deleted`, ou `updated` en `canceled` ou `incomplete_expired` | fin : le gratuit |
| `invoice.paid` d'une recharge | 100 crédits, quel que soit l'ordre d'arrivée (elle est payée) |

- **Où Stripe met les métadonnées** : sur la session et l'abonnement, dans `metadata` ; sur une facture, dans `parent.subscription_details.metadata` (API récentes), `subscription_details.metadata` (API de 2022 à 2024) ou sur ses lignes. Sans elles, le titulaire se retrouve par son client Stripe, que l'annuaire garde au premier paiement.
- **L'ordre** : Stripe ne le garantit pas. L'instance garde la naissance du dernier événement qui a changé l'offre ; un événement plus ancien ne la change plus. Un événement sans effet (une montée pas encore payée) ne compte pas : il ne fait pas écarter le paiement né juste avant lui. Une relivraison (même identifiant) ne fait toujours rien.
- **L'impayé ne perd rien** : le titulaire garde son portrait, ses comptes, son journal. Le clone tourne dans les limites du gratuit, donc s'arrête vite (son plafond du mois est déjà dépassé, plus bas). Le titulaire est prévenu une seule fois ; `GET /moi` et le relevé chiffré montrent `impaye`.

### 2. Le plafond de dépense du mois, par offre

Dans `commun/offres.ts`, chaque offre a maintenant `plafondMois` (dépense en modèles du mois, en dollars) et `recetteMois` (sa plus petite recette nette d'un mois, par zone : le prix payé à l'année, moins la TVA à 20 % et les frais de Stripe). Le moteur s'arrête quand l'un des deux plafonds, du jour ou du mois, est atteint.

| Offre | Recette nette la plus basse (Europe, à l'année) | Plafond du mois | Ce qu'il laisse au pire | Ce qu'il faut pour tout ce qui est promis |
|---|---|---|---|---|
| Free | 0 | 1 $ | coût d'acquisition (0,77 $ au plus, [10](10-tarifs.md)) | 0,58 $ (25 crédits) et le tri |
| Plus | 13,36 $ | 11 $ | 18 % | 9,20 $ de crédits et 0,80 $ de tri |
| Pro | 66,92 $ | 56 $ | 16 % | 46 $ et 2,40 $ |
| Ultra | 133,86 $ | 113 $ | 16 % | 103,50 $ et 4 $ |
| Local | 3,19 $ | 2,50 $ | 22 % | 1,73 $ |

Les deux règles sont vérifiées par un essai (`test/facturation.test.ts`) : **le plafond du mois ne dépasse jamais 85 % de la plus petite recette, et ne coupe jamais ce qui est promis** (le crédit compté à 2,3 centimes, son coût au lancement d'après #191). Une recharge relève le plafond du mois de 3 $ (85 % de sa recette nette). Le plafond du jour reste, contre une boucle.

Si les prix bougent (la grille de #191), ces deux règles disent comment recaler les chiffres.

### 3. La période des crédits d'un abonné

Un premier paiement ouvre une période pleine, qui court d'une date anniversaire à la suivante, comme la facture de Stripe (le 31 tombe au dernier jour d'un mois plus court). Un renouvellement, une montée ou un impayé réglé gardent la date. La fin revient au mois calendaire du gratuit. La dépense du mois suit la même période.

### 4. La trésorerie : la recette contre la dépense, chaque heure

- **Le bilan** (`clone/src/porte/tresorerie.ts`) : la recette du jour, c'est le nombre de titulaires de l'annuaire par offre et par zone, fois leur recette nette du mois, divisé par 30. Un titulaire en impayé est au gratuit dans l'annuaire : il ne compte pas. La dépense du jour vient des caisses de la passerelle, moins la part des gratuits (qui n'a pas de recette et garde son propre plafond).
- **Chaque heure** (déclencheur `7 * * * *` dans `clone/wrangler.jsonc`), la porte pose la recette du jour dans la passerelle et écrit le bilan au journal. **L'alerte** : la dépense des payants dépasse leur recette du jour (ligne `alerte-tresorerie`, genre `depasse`). **La vigilance** : après six heures, la dépense projetée sur tout le jour la dépasserait (genre `projection`). Une seule requête groupée de l'annuaire, quel que soit le nombre de titulaires.
- **La console** lit le même bilan : `GET /interne/admin/tresorerie`, avec la clé d'administration. Des nombres seulement, jamais un titulaire.
- **Le plafond de la passerelle suit la recette** : le plus grand du plafond fixe (le plancher : 50 $ chez Claude, 20 $ en maison) et d'une part de la recette du jour (`PART_RECETTE_ANTHROPIC` 0,5 et `PART_RECETTE_MAISON` 0,2 dans `passerelle/wrangler.jsonc`). Une recette pas reposée depuis deux jours ne compte plus : le plafond retombe au plancher. La part des gratuits reste calculée sur le plancher : elle ne grandit pas avec les payants.

Ordre de grandeur : 1 000 abonnés Plus font environ 445 $ de recette par jour. Le plafond de Claude passe alors à environ 220 $ par jour, et celui des modèles maison à environ 90 $. L'usage typique (5,20 $ par mois et par abonné, d'après #191) coûte environ 175 $ par jour, tous modèles compris.

### Les essais

`cd clone && npm test` : 335 essais verts, dont 14 nouveaux dans `test/facturation.test.ts` (les règles des offres, la lecture des événements, l'impayé et son retour, la montée et la descente, la fin et l'ordre, une montée pas encore payée qui n'écarte pas le paiement né avant elle, la période anniversaire, le plafond du mois, le bilan, l'alerte et le plafond qui suit la recette). `npx tsc --noEmit` passe.

## Pourquoi « à tout instant » tient maintenant

Trois étages :

1. **Par titulaire** : un payant ne peut pas dépenser en modèles plus de 85 % de ce qu'il paie au plus bas, sur sa période de facture. Un impayé le ramène tout de suite au plafond du gratuit. Une montée n'est donnée qu'après paiement.
2. **Pour tous** : la dépense en modèles de la journée ne dépasse pas le plus grand du plancher et de 70 % de la recette du jour des payants.
3. **Les yeux** : l'alerte de chaque heure, si un réglage ou un prix se trompe.

**Les réserves** :

- **Le gratuit et l'essai** n'ont pas de recette. Ils sont bornés : 1 $ par mois et par gratuit, et la part des gratuits dans la passerelle (30 % du plancher, soit 21 $ par jour au plus pour tous ensemble). C'est la seule dépense possible sans recette : un choix, à garder bas.
- **Les litiges et remboursements** ne sont pas lus : l'objet d'un litige chez Stripe ne porte ni client ni métadonnées. Il faudra une clé Stripe restreinte en lecture, ou que la console les transmette.
- **Un coupon à 100 % ou un essai sans paiement** (`payment_status` à `no_payment_required`) donne l'offre de la session. L'essai de #191 ne doit donc pas porter `offre` dans ses métadonnées : il lui faut son propre geste.
- **Le relevé du coût réel** : les plafonds supposent un crédit à 2,3 centimes. Si le coût réel monte, c'est le poids des tâches qui change ([10](10-tarifs.md)), et l'alerte le dira.

## Ce qui manque encore, dans l'ordre

### Avant d'ouvrir les payants (bloquant)

1. **Trancher la grille** (Julien, [PR #191](https://github.com/megga/megga-agents/pull/191)) : essai, usage seul, dépassement. Ensuite le code de la grille (essai de 14 jours, porte-monnaie, tranches de 10 d'avance), puis recaler `plafondMois` et `recetteMois` avec les deux règles plus haut.
2. **Le paiement dans la console** (Claude, PR à part) : créer la session Stripe Checkout côté serveur avec `metadata` **et** `subscription_data.metadata` portant `titulaire` et `offre` (sans le second, les événements de l'abonnement n'ont rien) ; le portail client de Stripe pour changer d'offre ou résilier ; l'écran de la jauge et de l'impayé.
3. **Stripe en ligne** (Julien, marche à suivre) :
   - les produits et prix (mensuel et annuel), Stripe Tax ;
   - un point d'arrivée des événements sur `https://clone.megga.ai/stripe`, avec exactement : `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted` ;
   - son secret de signature posé sur la porte : `npx wrangler secret put STRIPE_SIGNATURE` depuis `clone/` (saisie masquée ; `secrets.sh` ne le pose pas encore) ;
   - les relances automatiques (Smart Retries), puis **résilier l'abonnement** quand toutes ont échoué (les deux choix de Stripe marchent, la résiliation est plus claire pour le titulaire) ;
   - le portail client : descente et résiliation à la fin de la période payée.
4. **Les plafonds chez les fournisseurs** (Julien) : une limite de dépense mensuelle dans la console d'Anthropic, au-dessus du plafond de la passerelle (le dernier fusible si notre code se trompait) ; la conservation zéro (déjà dans [15](15-deploiement.md)).
5. **Être prévenu** (Julien et Claude) : brancher la ligne `alerte-tresorerie` sur une notification. Le plus simple et le plus sûr : la console lit `/interne/admin/tresorerie` chaque heure et prévient par les destinations d'alerte de l'atelier (code de la console, à faire). Dans Cloudflare, activer aussi les notifications de facturation à l'usage du compte (à vérifier dans le tableau de bord, Notifications).
6. **Un environnement d'essai en ligne** (Claude propose, Julien décide) : aujourd'hui, le premier déploiement d'une version est la production. Un `env` d'essai dans les trois `wrangler.jsonc` (Workers, annuaire et caisses à part, Stripe en mode test) laisse vérifier un paiement de bout en bout avant les vrais clients.
7. **La page d'état et les sondes** : [10](10-tarifs.md) promet 99,5 % en Plus et 99,9 % en Pro et Ultra ; rien ne le mesure encore.

### Pour grandir

8. **L'index de l'annuaire sur `stripe_client`** : une migration de l'annuaire (`CREATE INDEX`), à numéroter avec Julien pour ne pas croiser les siennes. Sans elle, retrouver un titulaire par son client Stripe lit tout l'annuaire : sans effet à 1 000 titulaires, à éviter à 100 000.
9. **Les naissances** : 5 par minute pour toute la console (`DEBIT_NAISSANCES`), soit 7 200 par jour. Assez au lancement, trop pour un jour de lancement public : à relever avant une annonce.
10. **La trésorerie unique** : chaque appel de modèle passe deux fois par l'objet de son fournisseur. Un objet tient environ 1 000 requêtes par seconde (à revérifier) : largement au-delà de 10 000 payants, à répartir (par zone, puis par heure) vers 100 000.
11. **Le relevé de tous les titulaires** (`/interne/releves`) s'arrête à 50 : à paginer pour la relecture mensuelle du coût par crédit.
12. **Le sommeil et l'effacement planifiés** : un clone d'essai fini, résilié ou gratuit inactif garde ses alarmes (point du jour, consolidation de nuit) et se réveille chaque jour pour rien. À faire : le mettre en veille (plus d'alarmes) après 30 jours sans visite (`vu_le` existe dans l'annuaire), le prévenir à 11 mois, l'effacer à 12 ([10](10-tarifs.md)). Une passe quotidienne de la porte, qui demande une colonne de l'annuaire : même remarque que le point 8.
13. **La valve du gratuit** : `PLACES_GRATUITES` est un nombre fixe (1 000). Avec la grille de #191, le gratuit disparaît ; sinon, le calculer chaque mois sur la marge à partir du bilan de trésorerie.

### Ce que cette PR ne change pas, à savoir

- Le moteur dit encore « J'ai atteint ma limite du jour » quand c'est le plafond du mois qui est atteint : `moteur.ts` est touché par plusieurs PR ouvertes (#196, #197, #198, #200), le message changera après elles.
- Le gratuit garde son mois calendaire ; le titulaire qui a résilié repart sur un mois de gratuit neuf (25 crédits, 1 $ de plafond).

## La plateforme d'agents d'entreprise

Elle n'est pas faite pour grandir de la même façon, et c'est voulu : un client entreprise est inscrit à la main (scripts, base Neon à lui), son agent tourne dans **un conteneur à lui, toujours éveillé** (environ 7 $ par mois, décision de Julien du 17.11.2026 pour que les vocaux n'attendent pas). Trois points avant d'en avoir beaucoup :

1. **`max_instances` vaut 50 par zone** dans `porte/wrangler.jsonc` : au-delà de 50 clients dans une zone, un nouveau conteneur ne démarre pas. À relever avant d'y arriver.
2. **Un client qui ne paie plus coûte encore** : l'atelier passe son statut à « retard » ou « parti » (`atelier/routes_stripe.py`), mais rien n'arrête son conteneur ni sa veille de 4 minutes. À faire : arrêter la veille d'un client « parti », puis son conteneur après un délai choisi par Julien.
3. **Le forfait vise trois fois notre coût** (`atelier/forfaits.py`), mais aucun plafond de dépense en modèles par client n'existe côté entreprise : à ajouter sur le modèle du clone si un client peut faire tourner son agent sans limite.

## Questions pour Julien

1. Les plafonds du mois (au plus 85 % de la plus petite recette) : d'accord ? Plus bas protège mieux, mais coupe plus tôt un titulaire qui consomme tout.
2. Le plafond de la passerelle qui suit la recette (50 % pour Claude, 20 % en maison) : d'accord, et quel plancher garder au lancement ?
3. L'impayé au gratuit dès le premier refus, ou un délai de grâce de quelques jours (le temps des relances de Stripe) ? Le premier protège la marge, le second le titulaire dont la carte a expiré.
4. Qui prévient de l'alerte de trésorerie : la console (recommandé), ou une notification de Cloudflare ?
5. Un environnement d'essai en ligne avant d'ouvrir les payants ?
