# 26. Le paiement du clone

Lot 3 de l'audit du logiciel (constats B2 et I19). Décisions : Q2 et Q3 (Thomas, 29.11.2026), Q6 (code par e-mail au plancher), et les réponses A à H de Julien du 01.12.2026 (« Oui, tout »). Ce document décrit la porte (PR 3.1) ; la console suit (3.3 à 3.6).

## La grille

| | Plus | Pro | Ultra |
|---|---|---|---|
| Au mois | 20 | 100 | 200 |
| À l'année (deux mois offerts) | 199 | 990 | 1 990 |
| Crédits par mois | 400 | 2 000 | 4 500 |

- En francs suisses en Suisse et au Liechtenstein, en euros ailleurs ; les prix affichés sont les prix payés (taxes comprises, sans Stripe Tax en test : décision E).
- Plus d'offre gratuite. Un essai de 14 jours à 50 crédits, avec carte (la carte seule à la page de paiement), une fois par personne (l'empreinte de l'adresse et celle de la carte, gardées après un effacement). Les fonctions de l'essai sont celles de l'offre choisie ; sa dépense en modèles est bornée à 1 $ par jour et son tri à 1 000 mails. Une carte qui a déjà servi à l'essai d'un autre titulaire arrête l'essai sans rien prélever : la personne revient sur « Votre offre », sans essai. De même pour un second essai du même titulaire (deux pages de paiement ouvertes à la fois), et quand les places du mois sont parties entre l'ouverture de la page et son paiement ; dans ce dernier cas, la personne garde son droit à un essai le mois suivant. Un abonnement que l'instance a déjà vu payé, remis en essai chez Stripe (des jours offerts par l'équipe), est gardé, mais il passe aux 50 crédits et aux bornes de l'essai pendant ces jours ; un essai déjà accordé ne dépend plus des places. Un nouvel abonnement en essai créé à la main chez Stripe suit la règle commune : arrêté si le titulaire a déjà eu le sien (pour offrir un accès, l'accès offert par MEGGA). Avant d'arrêter un essai, la porte relit l'abonnement : s'il n'est plus en essai, elle le garde ; payé pendant l'arrêt même, il est remboursé, sauf panne ou croisement avec le remboursement d'un annuel, signalés au journal (`essai-arrete-remboursement-a-verifier`).
- Une réponse écrite dans le style du titulaire coûte 2 crédits (condition de la grille).
- À l'année, les crédits se donnent un mois à la fois, à partir du début de l'année.
- La source unique est `clone/commun/offres.ts` (`PRIX`, `ESSAI`) ; le catalogue de Stripe en est la copie (`outils/catalogue-stripe.mjs`).

## Les modes

`PAIEMENT` dans `wrangler.jsonc` :

- `coupe` (aujourd'hui) : rien ne change par rapport à avant le lot 3 : naissance en gratuit sous `PLACES_GRATUITES`, mois calendaire, aucun appel à Stripe ;
- `test` : la clé de test de Stripe (`STRIPE_CLE`, `rk_test_…`), rien n'est prélevé ; seuls les titulaires de `PAIEMENT_TEST_TITULAIRES` passent par le paiement (une carte de test ne donne d'offre à personne d'autre), les autres gardent la naissance gratuite ;
- `reel` : la clé réelle, seulement avec l'accord exprès de Julien ; pour tous.

Une clé d'un autre mode que celui demandé, ou l'absence de `STRIPE_SIGNATURE`, fait échouer chaque appel à Stripe (502) : jamais un repli silencieux sur le gratuit. Chaque identifiant de Stripe (client, abonnement, essai) est noté avec son mode : ceux de test ne valent rien en réel, et un événement d'un autre mode est ignoré.

## Ce que fait la porte (paiement ouvert)

- **La naissance** (paiement réel) : sans abonnement (`offre` « aucune », `statut` « sans ») ; `PLACES_GRATUITES` borne les essais accordés du mois (décision D), un par titulaire, comptés seulement quand l'essai est accordé (table `essais`, genre « place » ; un essai refusé pour sa carte n'en prend pas) : au-delà, l'offre reste possible, sans essai ; à 0, les inscriptions ferment. Les comptes nés en gratuit avant l'ouverture sont « sans » : ils passent par « Votre essai ».
- **Un seul abonnement** : la page de paiement n'en ouvre pas un second (un abonnement déjà vivant chez Stripe est repris, les pages encore ouvertes sont fermées) ; si deux naissent malgré tout, l'instance garde le premier et la porte arrête et rembourse le second ; un ancien qui finit n'efface pas celui qui vit.
- **Le clone qui attend** : sans abonnement, en pause pour un impayé de plus de 14 jours, ou sans crédits (de l'essai ou du mois), il ne fait ni tâche, ni tri, ni point du jour, ni envoi ; rien n'est perdu, les échéances reprennent au paiement. `GET /moi` dit `abonnement` et `attente` (`abonnement`, `pause`, `essai`, `credits` ou null).
- **La période des crédits** suit la facture : le début de l'essai, puis celui de chaque période payée.
- **Les événements de Stripe** (`POST /stripe`) : l'abonnement est relu chez Stripe à chaque événement (l'ordre d'arrivée ne compte pas) puis appliqué à l'instance et recopié dans l'annuaire. Un client inconnu (les agences de l'atelier, sur le même compte) est ignoré ; le clone n'emploie jamais les métadonnées de l'atelier (`client`, `forfait`, `type`).
- **Paiement refusé** : un e-mail ; le clone continue 14 jours, puis se met en pause (et un e-mail) jusqu'au paiement. Un abonnement jamais payé (la fin d'un essai refusée) se met en pause tout de suite, sans les crédits de l'offre ; seule une facture payée, d'un montant non nul, compte comme un paiement, car Stripe ne tente le premier prélèvement qu'environ une heure après la fin de l'essai (jusqu'à trois jours si un point d'arrivée du compte ne répond pas). Sans nouvelles de Stripe trois jours après la fin d'une période, l'abonnement ne vaut plus, et `GET /paiement` le relit.
- **Résiliation** : à la fin de la période ; un annuel s'arrête à la fin du mois commencé et le reste est rendu par un avoir de Stripe (ce qui a été payé pour l'année, moins les mois commencés au prix mensuel, comptés à la date d'arrêt de Stripe, moins ce qui a déjà été rendu ; conditions § 10, décision F). Jamais plus rendu, même si l'événement est relivré.
- **Effacement du compte** : chaque abonnement vivant est arrêté chez Stripe d'abord (un annuel remboursé de même), le solde des crédits achetés est rendu au prix payé (voir « Le solde rendu »), les pages ouvertes sont fermées, puis le client est effacé chez Stripe ; une panne de Stripe empêche l'effacement plutôt que de laisser un abonnement sans titulaire. Le changement d'adresse suit chez Stripe (reçus et factures).
- **Le solde rendu** (conditions § 10) : quand le titulaire supprime son compte, un avoir par facture, des derniers paquets aux premiers ; pas à l'effacement à douze mois, et jamais une tranche de l'usage. `credits_remboursables` ne monte qu'à un achat : une montée d'offre ou un don ne rend pas remboursables des crédits déjà utilisés. L'instance écrit d'abord le plan (`solde_plan`) et retire les crédits, puis la porte passe les avoirs. Après une panne, le journal dit ce qui reste dû (`solde-en-attente` ; l'avoir a pu passer malgré la panne, sa réponse perdue : regarder la facture chez Stripe avant de rendre à la main), les crédits restent retirés, l'usage à la tranche est éteint, et le plan attend la prochaine demande de suppression ou l'effacement à douze mois ; ce que l'équipe rend de la facture entre-temps se déduit (`solde-reduit` : l'avoir est passé, rien à faire). Un avoir que Stripe refuse pour de bon laisse la ligne `solde-a-verifier` au journal : vérifier la facture chez Stripe avant de rendre quoi que ce soit.
- **Les e-mails** (depuis `compte@notifications.megga.ai`, nom « MEGGA », mise en page de la toile) : fin de l'essai 3 jours avant, renouvellement de l'annuel 30 jours avant, paiement refusé, pause. Stripe n'envoie que ses reçus et ses factures.
- **Le parrainage** est récompensé au premier vrai paiement, jamais pendant l'essai.
- **Les crédits en plus** (Q3 : attendre, acheter, à l'usage ; PR 3.2) : au prix du crédit au-delà de l'offre (6, 5,5 et 5 centimes en Plus, Pro, Ultra), payés avec la carte de l'abonnement par une facture à part (son reçu, lisible dans le portail), un abonné seulement :
  - acheter 100, 500 ou 1 000 crédits, qui ne périment pas ; hors de Suisse, la demande de commencer tout de suite d'abord ; la console donne une clé par achat (`cle`) : un double clic ou un nouvel essai retombe sur la même facture ;
  - continuer à l'usage : allumé, le clone paie d'avance les tranches de 10 crédits qu'il lui faut quand ses crédits sont épuisés, sous le plafond du mois (Plus 20, 50, 100 ou aucun ; Pro 100, 200, 500 ou aucun ; Ultra 200, 500, 1 000 ou aucun ; par défaut le prix de l'abonnement) ; le plafond atteint, le clone attend ; allumer l'usage, relever ou retirer le plafond demandent une preuve d'identité, l'éteindre ou baisser le plafond, non ; un nouvel abonnement repart usage éteint, plafond par défaut, et un changement d'offre ramène le plafond dans la liste de l'offre ;
  - un paiement de l'usage refusé par la banque : le clone attend (« credits »), un e-mail part une fois ; un nouvel essai vient avec une autre carte, l'usage rallumé, ou un jour plus tard, avec une nouvelle clé d'idempotence ; une panne de Stripe fait attendre cinq minutes sans e-mail (une clé refusée, 401 ou 403, est une panne de MEGGA) ; une tranche n'est jamais payée quand le plafond du jour empêche la tâche ;
  - les clés d'idempotence d'une facture de crédits portent la clé du geste, la carte et le montant : rejoué tel quel, un geste retombe sur le même paiement ; une panne au paiement relit la facture (payée : comptée ; ouverte : annulée, et l'essai suivant prend une autre clé) ; un achat sans rien de prélevé répond 502 `rien_preleve: true`, pour que la console prenne une autre clé ;
  - un changement d'offre ne relève jamais le plafond de l'usage (le plus haut de la nouvelle liste sous l'ancien, sinon l'usage s'éteint) ; une descente d'offre dans la période garde les crédits compris jusqu'au renouvellement ;
  - les crédits se prennent dans cet ordre : ceux de la période et les recharges, les offerts, les achetés, puis les tranches de l'usage ; à la fin de la période, le reste payé des tranches rejoint les achetés (rien de payé ne périme) ; une montée d'offre dans la période relève les crédits compris notés ; chaque facture n'est comptée qu'une fois (au paiement ou par son événement).
- **Les alertes** (e-mails de la toile), à un abonné, une fois par période : 20 % de tout ce qui reste (achetés et offerts compris ; « Continuer à l'usage » seulement s'il est éteint), crédits épuisés (sans l'usage allumé), plafond atteint, paiement de l'usage refusé. Ni à l'essai ni à l'accès offert, à qui acheter et l'usage sont fermés. Paiement coupé, la notification d'avant (80 % utilisés) reste.
- **L'accès offert** à l'équipe : `POST /interne/admin/offert` `{ titulaire, offre }` (offre null pour le retirer), par-dessus l'abonnement de Stripe, qui revaut quand l'accès est retiré ; refusé paiement coupé.

## Les comptes sans abonnement

Un compte sans abonnement passe en veille après 30 jours sans visite, reçoit un e-mail au bout de 11 mois, et est effacé au bout de 12 (confidentialité, section 8 ; après une résiliation, conditions, section 11). Trois passages par jour le font, chacun derrière sa variable de `clone/wrangler.jsonc` : `fermee`, `a-vide` (il compte ce qu'il ferait, sans rien écrire ni envoyer) ou `ouverte`.

| Passage | Variable | Ce qu'il ferait maintenant (clé d'administration, toujours à vide) |
|---|---|---|
| la veille, `src/porte/veille.ts` | `VEILLE` | `GET /interne/admin/veille` |
| l'avis des onze mois, `src/porte/effacement.ts` | `AVIS_EFFACEMENT` | `GET /interne/admin/effacement` |
| l'effacement, `src/porte/effacement-douze.ts` | `EFFACEMENT` | `GET /interne/admin/effacement-douze-mois` |

Le délai part de la fin de l'abonnement (`sans_le`) ou, pour un compte né en paiement réel et jamais abonné, de sa naissance (`cree_le`) ; une visite plus récente le fait repartir. Restent dehors, parce que rien ne dit depuis quand ils sont sans abonnement : un compte né avant le paiement réel (`statut` NULL), un compte du mode test, un compte sans date dont l'annuaire, Stripe ou l'instance garde la trace d'un abonnement ou d'un accès offert. Un compte coupé par l'équipe reste dehors aussi.

L'ordre d'ouverture, chaque étape avec l'accord de Julien :

1. `PAIEMENT` à `reel`. Avant, aucun des trois passages ne regarde un compte : à vide, la veille ne laisse qu'une ligne de journal à zéro par jour.
2. `VEILLE` à `a-vide` (posé le 22.12.2026), la liste lue, puis `ouverte`. À vide, le passage ne demande rien aux instances : la liste peut nommer des comptes que la leur refusera ensuite (un accès offert puis retiré).
3. `AVIS_EFFACEMENT` à `a-vide`, puis `ouverte`. Il ne regarde que les comptes en veille depuis une semaine au moins.
4. Dans la console, `FERMETURE_EFFACES` à `a-vide`, puis `ouverte` (par Thomas) : elle ferme l'adresse et la connexion des comptes que le clone a effacés, ce que la porte ne peut pas faire. Elle se lit par `GET /api/admin/clones/effaces`, vide tant que rien n'est effacé, et se change par un déploiement de la console.
5. `EFFACEMENT` à `a-vide`, longtemps, la liste et les raisons des refus lues, puis `ouverte`. Un effacement ne revient pas. Avant de l'ouvrir, régler `LOT_EFFACEMENT` : le passage examine 20 comptes par jour, refus compris, et chaque inscription restée sans abonnement finit par y entrer. Au-delà de 20 échéances par jour, des comptes restent après la date que leur e-mail annonce ; `lotPlein` le dit dans le rapport.

Un passage refermé ne fait plus rien dès le lendemain, sauf une réouverture : un compte que l'effacement avait fermé sans l'avoir encore décidé (`a-relire`) est rendu à la personne, même avec `EFFACEMENT` à `fermee` ou `a-vide`. Un effacement déjà décidé et interrompu ne se finit qu'avec `EFFACEMENT` à `ouverte` ; la liste du passage à vide le montre (`aFinir`).

## Le contrat pour la console

Avec la session du titulaire :

| Route | Corps | Réponse |
|---|---|---|
| `GET /paiement` | | `paiement` (coupe, test, reel), `etat` (ancien, sans, essai, actif, impaye, pause, offert), `offre`, `rythme`, `devise`, `debut`, `fin`, `finEssai`, `arret`, `impayeLe`, `essaiPris`, `essaiPossible`, `attente`, `credits`, `prix`, `essai`, `renonciation` |
| `POST /paiement/commencer` | `offre`, `rythme` (mois, an), `tout_de_suite` (sans essai, hors de Suisse), `depuis` (essai, forfait) | `url` de la page de paiement de Stripe, `essai` ; 400 `champ: "tout_de_suite"` si l'accord manque ; 409 si un abonnement court déjà |
| `POST /paiement/retour` | `session` (le `cs_…` du retour) | l'état relu tout de suite |
| `POST /paiement/maintenant` | | « Commencer maintenant » : l'essai finit, le mois se paie ; 403 `preuve: true` sans preuve récente |
| `POST /paiement/portail` | `flux` absent, `carte`, `resilier`, ou `changer` avec `offre` et `rythme` | `url` du portail de Stripe ; 403 `preuve: true` sans preuve récente |
| `POST /paiement/facture` | | `url` de la facture à payer d'un impayé ; 404 sans facture |
| `POST /paiement/credits` | `credits` (100, 500, 1000), `cle` (une par fenêtre d'achat, 16 à 80 lettres, chiffres, `-` ou `_`), `tout_de_suite` (hors de Suisse) | l'abonnement relu, `achetes` compris ; 402 carte refusée ; 403 `preuve: true` ; 409 sans abonnement payé |
| `PUT /paiement/usage` | `actif`, `plafond` (un des plafonds de l'offre, dans la devise ; null : aucun) | l'abonnement relu ; l'allumer, relever ou retirer le plafond demandent une preuve récente (403 `preuve: true`) ; 409 sans abonnement ou plafond hors de la liste |

`GET /paiement` dit aussi `periodeFin` (la fin de la période des crédits, le mois en cours d'un annuel), `usage` (`actif`, `plafond` en centimes ou null, `credits` et `montant` de la période), `achetes`, `prixCredit` (en dixièmes de centime), `paquets` et `plafonds` (ceux de l'offre). L'attente `plafond` s'ajoute aux autres.

Avec la clé d'administration (la console de l'équipe, 3.6 ; `src/porte/argent.ts`), qui décide qui peut faire chaque geste, garde le motif et l'accord de Thomas au-delà de 50, et note chaque geste à son journal :

| Route | Corps | Réponse |
|---|---|---|
| `GET /interne/admin/grille` | | la grille des clones (`prix`, `credits`, `essai`, `prixCredit`, `paquets`), de `commun/offres.ts` |
| `GET /interne/admin/argent?id=…` | | `paiement`, `pays`, `stripe` (un client de Stripe dans le mode du titulaire), `abonnement` (comme `GET /paiement`, la jauge `credits` comprise), `factures` : les 24 dernières, payées ou refusées par la banque, sans les tranches de l'usage (celles de l'abonnement en cours et les paquets achetés lus à part, pour que des centaines de tranches ne les cachent pas) (`id`, `numero`, `montant` en centimes, `devise`, `etat` payee ou refusee, `le`, `credits` pour un achat, `rembourse`, `avoirs` avec leur `motif`), null si Stripe ne répond pas ; des nombres : ni l'adresse publique d'une facture ni rien de ce que Stripe sait du titulaire ; 404 titulaire introuvable |
| `POST /interne/admin/rembourser` | `titulaire`, `facture` (`in_…`), `montant` (centimes), `motif`, `cle` (une par demande) | `avoir`, `montant`, `devise`, `le` : un avoir de Stripe remboursé, une fois par clé (la clé est gardée sur l'avoir : rejouée même après les 24 heures de Stripe, elle rend le même) ; 404 facture d'un autre client ; 409 paiement fermé, facture non payée, montant au-delà de ce qui reste payé (`reste`), ou avoir refusé par Stripe |
| `POST /interne/admin/credits` | `titulaire`, `credits` (50, 100, 500), `cle` (une par fenêtre) | l'abonnement relu, `nouveau` : des crédits offerts qui ne périment pas, une fois par clé ; ni notification ni e-mail au titulaire (texte à écrire) |
| `POST /interne/admin/portail` | `titulaire` | `url` d'une session du portail de Stripe du titulaire, que l'équipe ouvre tout de suite (une session courte : elle ne s'envoie pas) ; 409 paiement fermé ou sans client |

L'avoir du titulaire porte le motif de l'équipe s'il est l'un de la toile (Double prélèvement, Erreur de notre part, Rétractation), sinon « Remboursement » ; le motif entier reste dans ses métadonnées (`usage` clone-remboursement, `motif`, `cle`). Rembourser un achat de crédits retire de ses achetés la part remboursée de ces crédits, comptée sur tout ce qui a été rendu de la facture et arrondie une fois (au plus ce qu'il en reste). Un 409 de Stripe (la même clé encore en cours) rend l'avoir fait sous cette clé, sinon une panne à refaire (502). Le motif d'un avoir fait à la main dans le tableau de bord ne sort pas. Le remboursement automatique d'un annuel déduit tout avoir déjà fait sur l'année, ceux de l'équipe compris : l'année ne rend jamais plus que les mois non commencés. Un remboursement fait dans le tableau de bord de Stripe sans avoir n'est pas vu : l'équipe rembourse depuis la console.

Stripe ramène le titulaire sur `https://app.megga.ai/clone/essai?session=…` (ou `/clone/reglages/forfait` avec `depuis: "forfait"`). Les pannes de Stripe rendent 502 « paiement indisponible ».

## La mise en route (Julien)

1. Dans le tableau de bord de Stripe, en mode test : une clé restreinte « Clone MEGGA » avec, en écriture, Customers, Checkout Sessions, Subscriptions, Invoices, Invoice items, Credit notes, Refunds, Customer portal ; en lecture, Prices, Invoices, Payment methods. La poser : `npx wrangler secret put STRIPE_CLE` (dans `clone/`).
2. Le catalogue, avec une clé secrète de test : `STRIPE_CLE_CATALOGUE=sk_test_… node outils/catalogue-stripe.mjs --poser-secret` (produits, prix, portail, point d'arrivée, et `STRIPE_SIGNATURE` posé sans s'afficher).
3. Réglages communs aux agences, à vérifier : après les nouvelles tentatives d'un paiement refusé, l'abonnement passe en « impayé » (pas résilié) ; les rappels de Stripe aux clients coupés (les nôtres partent) ; reçus et factures gardés.
4. Les identifiants des comptes d'essai dans le secret `PAIEMENT_TEST_TITULAIRES`, posé par Julien (`npx wrangler secret put PAIEMENT_TEST_TITULAIRES`, dans `clone/` ; jamais dans `wrangler.jsonc`, qui est public), puis `PAIEMENT` à `test` dans `wrangler.jsonc` et le déploiement du clone, avec l'accord de Julien.

À vérifier en mode test, contre le vrai Stripe : l'état de l'abonnement entre la fin d'un essai et le premier prélèvement ; que la clé restreinte lit la dernière facture avec l'abonnement (`expand`) ; la configuration du portail (un produit par offre et par devise, l'essai gardé au changement d'offre) ; qu'une montée d'offre refusée au paiement ne s'applique pas ; qu'un `cancel_at` se pose sur un annuel résilié à la fin de sa période ; qu'un avoir rembourse avec la clé restreinte ; la recherche des factures (`/v1/invoices/search`) et la liste des avoirs par client avec elle (3.6) ; qu'après un changement de carte au portail, une tranche de l'usage et un achat de crédits prélèvent la nouvelle carte (Stripe la pose sur le client, `invoice_settings.default_payment_method` ; la porte lit celle de l'abonnement, et laisse Stripe choisir quand il n'en a plus).

## Ce qui reste

- 3.3 à 3.5 : « Votre essai », Forfait et crédits (la ligne « Tout l'historique lu » quitte les offres, décision H), le logiciel qui attend.
- 3.6 : l'argent des clones dans la console de l'équipe (toile v282) : la porte rend l'argent d'un titulaire, rembourse, offre des crédits et donne le lien du portail ; la console suit.
- Le logo et les images des e-mails sont servis par `megga.ai/courriels/` depuis le gabarit commun (`clone/commun/courriels.ts`, PR 351) ; ceux de `megga.ch/images/email/` ne répondent plus.
