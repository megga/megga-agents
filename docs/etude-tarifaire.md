# Étude tarifaire de la plateforme

Étude du 22.12.2026, demandée par Thomas, à valider par Julien. Elle ne change aucun prix : la grille du clone reste dans `clone/commun/offres.ts`, le catalogue des agents d'entreprise reste un réglage de l'atelier.

## Ce qu'il faut retenir

1. **Le clone garde sa grille** : 20, 100 et 200 par mois, 199, 990 et 1 990 par an. Elle tombe sur les trois paliers du marché et laisse 67 à 73 % de marge brute à l'usage courant en Europe. Sa marge au plafond est mince (19 à 26 % en annuel) et tient à une condition déjà dans le code : une réponse dans le style du titulaire compte 2 crédits.
2. **Les agents d'entreprise n'ont pas encore de prix.** Nous proposons quatre forfaits, de 149 à 1 790 par mois hors taxes, soit 1,49 à 0,90 la conversation, plus un forfait sur devis. Le marché vend la résolution entre 0,50 et 2 $, et l'agent immobilier américain entre 0,30 et 2 $ par contact traité.
3. **Meta est devenu le premier coût d'une conversation WhatsApp en Europe.** Depuis le 01.10.2026, chaque réponse se paie au-delà de 1 000 messages par numéro et par mois : environ 0,017 $ en Suisse, 0,03 $ en France, 0,055 $ en Allemagne. La règle de Julien (vendre trois fois notre coût) donne 0,95 la conversation en Suisse, 1,28 en France et 1,92 en Allemagne.
4. **Un client d'entreprise au forfait Essentiel rapporte autant de marge qu'environ vingt-cinq abonnés Plus.** Les deux services sont rentables à l'unité ; ce sont les coûts fixes (équipe, validation Google, juriste, test d'intrusion) qui décident du seuil.

Aucun coût n'est encore mesuré sur de vrais clients. Les coûts d'achat sont lus sur les pages des fournisseurs, les volumes par conversation et par tâche sont des hypothèses écrites plus bas. Le relevé de l'atelier et celui du clone donneront les vrais chiffres ; les prix proposés gardent assez de marge pour absorber une erreur du simple au double sur le coût.

## Les services et leurs unités

| Service | Client | Unité vendue | État des prix |
|---|---|---|---|
| Clone Agent | particuliers, indépendants | le crédit (une tâche simple vaut 1 crédit) | grille décidée le 29.11.2026 |
| Agents d'entreprise (atelier, packs métier, WhatsApp, voix, API) | PME, d'abord les agences immobilières | la conversation (une personne servie sur une journée) | règle des trois fois, aucun prix arrêté |
| Options d'hébergement (zone suisse, installation chez le client) | entreprises | un supplément ou une licence | à fixer |

## Le clone

### La grille tient face au marché

| | Plus | Pro | Ultra |
|---|---|---|---|
| Par mois | 20 | 100 | 200 |
| Par an | 199 | 990 | 1 990 |
| Crédits par mois | 400 | 2 000 | 4 500 |
| Crédit au-delà | 6 centimes | 5,5 centimes | 5 centimes |
| Ce qu'on a ailleurs pour ce prix | un assistant généraliste (Claude Pro 20 $, ChatGPT Plus 23 €, Google AI Pro 21,99 €), 4 000 crédits Manus | cinq fois l'usage d'un généraliste, 20 000 crédits Manus | le palier le plus haut des généralistes, Poke Ultra à 199 $ |

Les prix sont taxes comprises en euros et en francs. À 20, Plus est 9 à 13 % sous ChatGPT Plus et Google AI Pro en France. Les assistants qui répondent aux mails dans le ton de l'abonné coûtent plus cher pour moins : Jace 25 $, Shortwave 30 $, Martin 35 à 49 $, Fyxer 49 $ par mois.

Le crédit à 5 centimes paraît cher à côté de ceux de Manus ou de Gumloop (0,5 centime) et de Lindy (1 centime). Il ne l'est pas à la tâche : une tâche courante coûte 2 à 250 crédits chez Lindy, environ 2,30 $ chez Gumloop, 1 $ et plus chez Manus. L'argument de vente est « une tâche, un crédit ». Il oblige à publier le barème des tâches lourdes (navigateur 6, minute de vocal 4, minute d'appel 6) avant d'ouvrir ces fonctions.

La remise annuelle de 17 % est celle de Claude, Perplexity, Manus et Microsoft. L'essai de 14 jours avec carte est plus long que celui des concurrents directs (7 jours chez Martin, Jace, Fyxer, Lindy).

### La rentabilité, et ce qui la menace

Le calcul détaillé est dans `10-tarifs.md`, sur la branche `clone-tarifs-annuel` (#191). Avec un crédit à 2,3 centimes de coût au lancement :

| Offre | Revenu net Europe | Coût à l'usage courant (40 % des crédits) | Marge courante | Marge au plafond, au mois | Marge au plafond, à l'année |
|---|---|---|---|---|---|
| Plus | 15,77 $ | 5,20 $ | 67 % | 32 % | environ 19 % |
| Pro | 80,03 $ | 21,52 $ | 73 % | 39 % | environ 26 % |
| Ultra | 160,37 $ | 46,12 $ | 71 % | 33 % | environ 19 % |

Trois points décident de ces marges.

**Le poids du style.** Une réponse écrite comme le titulaire part au palier standard et coûte environ 0,065 $. Comptée 1 crédit, elle effacerait la marge au plafond. Les 2 crédits de `POIDS.style` doivent rester jusqu'à ce que le palier léger tienne le style.

**Le coût d'une tâche n'est pas mesuré.** La revue (`23-revue.md`) le dit : une vraie boucle d'agent fait souvent 5 à 10 appels, pas 3. Si le crédit coûte 3,5 centimes au lieu de 2,3, la marge courante reste près de 55 %, mais l'abonné annuel au plafond coûte plus qu'il ne rapporte. Le remède est déjà prévu : on change le poids d'une tâche, jamais le prix d'une offre.

**Les frais de paiement sont comptés trop haut.** Le calcul prend 3 % plus 0,30 $. Stripe facture 1,5 % plus 0,25 € une carte européenne courante et 2,9 % plus 0,30 CHF une carte suisse, plus 0,7 % pour Billing. En zone euro, Plus gagne environ 0,20 par mois par rapport au calcul.

### Ce que nous recommandons

1. **Garder 20, 100, 200 et 199, 990, 1 990.** Aucun relevé de marché ne justifie d'y toucher avant la bêta.
2. **Mesurer le coût du crédit pendant la bêta de janvier**, par genre de tâche, et recaler les poids avant d'ouvrir le paiement réel. Le seuil d'alerte : un crédit au-dessus de 3 centimes de coût.
3. **Essayer un palier à 50 par mois pour 1 000 crédits** (crédit au-delà à 5,75 centimes) si les essais Pro convertissent mal. L'écart de 20 à 100 est le plus large du marché des assistants mail, qui se vend entre 25 et 50. La règle de la grille reste respectée : le crédit compris coûte 5 centimes, comme en Plus et en Pro.
4. **Vendre aux petites équipes avec la même grille, par siège**, facturée hors taxes, crédits mis en commun, à partir de trois sièges. Les repères : Dust 24 à 30 € par siège, Lindy 49,99 $ par utilisateur, Limova 79,90 € pour cinq utilisateurs. Un prix distinct pour les équipes peut attendre les premières demandes.
5. **Laisser l'usage seul (8 centimes) et l'offre Local (5 par mois) pour après la bêta.** Aucun des deux n'est codé, et Local tombe sur un palier d'entrée (5 à 10 par mois) où les outils locaux sont gratuits.

L'essai coûte au plus 2,60 $. Le repère de ChartMogul pour un essai avec carte est 30 % de conversion (bon entre 25 et 35 %) : un abonné coûte alors environ 9 $ d'essais, rendus par sa marge au premier mois.

## Les agents d'entreprise

### Ce que coûte une conversation

Hypothèses : 6 tours, 1,6 appel au modèle par tour sur Claude Sonnet (2 $ et 10 $ le million de jetons, cache lu 0,10 $), 8 000 jetons de consignes et d'outils en cache, deux écritures de cache, 8 messages envoyés, 30 % des conversations avec trois vocaux dits et deux écoutés, un gabarit utilitaire pour deux conversations.

| Poste | Suisse | France | Allemagne | États-Unis |
|---|---|---|---|---|
| Modèle | 0,13 $ | 0,13 $ | 0,13 $ | 0,13 $ |
| Voix (ElevenLabs, 0,08 $ les 1 000 caractères ; écoute 0,22 $ l'heure) | 0,04 $ | 0,04 $ | 0,04 $ | 0,04 $ |
| Meta, au-delà des 1 000 messages gratuits | 0,15 $ | 0,26 $ | 0,47 $ | 0,03 $ |
| **Une conversation** | **0,32 $** | **0,43 $** | **0,64 $** | **0,20 $** |
| Trois fois ce coût | 0,95 | 1,28 | 1,92 | 0,60 |

S'y ajoutent par client et par mois : son conteneur (1,50 $ endormi la nuit, 7,50 $ toujours éveillé) et les frais de paiement (environ 2,2 %).

Les montants de Meta par message viennent de sources tierces, les pages officielles ne les donnent que dans un sélecteur. Ils sont à confirmer sur la carte tarifaire de Meta, qui change au 01.01.2027.

### Ce que le marché fait payer

| Repère | Prix |
|---|---|
| Résolution chez les grands éditeurs | HubSpot 0,50 $, Intercom Fin 0,99 $, Gorgias 0,90 à 1,00 $, Zendesk 1,50 à 2,00 €, Salesforce 2 $ |
| Conversation IA chez les outils pour PME | Zoko 0,09 $, Landbot 0,10 €, Freshworks 0,49 $, Botpress 0,50 à 0,65 $ |
| Plateforme WhatsApp avec IA, à monter soi-même | Wati 64 €, Trengo 119 €, respond.io 199 $ par mois, frais Meta en plus |
| Agent immobilier aux États-Unis | Structurely 499 $ pour 250 contacts et 1 500 $ de mise en place, Lofty 60 $ pour 200 |
| « Employé IA » francophone | Limova 79,90 et 139,90 € par mois |
| Agent sur mesure par une agence française | 4 500 à 50 000 € de création, puis 390 à 890 € par mois |

Aucun acteur suisse ou francophone n'affiche de prix pour un agent WhatsApp d'agence immobilière. MEGGA vend un agent de métier livré prêt à servir, avec ses outils (annonces, portails, fiches, veille) : le bon repère est l'agent immobilier américain et l'agent sur mesure, pas la plateforme à monter soi-même.

### Les forfaits proposés

Prix hors taxes, les mêmes chiffres en francs, en euros et en dollars, saisis par devise dans le catalogue (`prix_devises`).

| | Départ | Essentiel | Pro | Business | Entreprise |
|---|---|---|---|---|---|
| Par mois | 149 | 349 | 790 | 1 790 | sur devis, dès 3 500 |
| Conversations par mois | 100 | 300 | 800 | 2 000 | au contrat |
| Prix d'une conversation | 1,49 | 1,16 | 0,99 | 0,90 | |
| Recharge | 50 pour 85 (1,70) | 100 pour 135 (1,35) | 100 pour 115 (1,15) | 250 pour 250 (1,00) | au contrat |
| À l'année | deux mois offerts | idem | idem | idem | au contrat |
| Agents et numéros | 1 | 1 | 2 | 5 | au contrat |
| Vocaux entendus et dits | oui | oui | oui | oui | oui |
| Voix de la marque | non | non | oui | oui | oui |
| Entrée par API | non | non | oui | oui | oui |
| Zone suisse | en option | en option | en option | comprise | comprise |
| Mise en service, une fois | 990 | 990 | 2 500 | 2 500 | sur devis |

La règle est celle du clone : la conversation comprise coûte moins que la recharge du même forfait, qui coûte moins que celle du forfait du dessous. De Départ à Essentiel, le forfait du dessus coûte moins cher dès la troisième recharge du mois ; d'Essentiel à Pro, dès la quatrième.

« Deux mois offerts » fait 16,7 % de remise, à saisir dans `remise_annuelle` : la même promesse que le clone.

Un agent ou un numéro de plus : 99 par mois. Il a son conteneur et sa franchise de messages chez Meta.

### La marge, forfait par forfait

Marge brute après le modèle, la voix, Meta, le conteneur et le paiement, enveloppe entièrement consommée puis à moitié :

| | Suisse | France | Allemagne | États-Unis |
|---|---|---|---|---|
| Départ | 80 %, 86 % | 80 %, 86 % | 79 %, 86 % | 81 %, 87 % |
| Essentiel | 73 %, 87 % | 67 %, 86 % | 56 %, 84 % | 79 %, 88 % |
| Pro | 67 %, 83 % | 57 %, 79 % | 39 %, 71 % | 77 %, 87 % |
| Business | 63 %, 81 % | 51 %, 75 % | 29 %, 65 % | 75 %, 86 % |

En Suisse et en France, chaque forfait reste au-dessus de 50 % même consommé en entier. À l'année et au plafond, Business tombe à 56 % en Suisse et 42 % en France.

L'Allemagne ne tient pas la règle des trois fois : Meta y facture la réponse 0,055 $. Deux remèdes, au choix de Julien : un supplément de 0,25 par conversation dans les pays où le message utilitaire dépasse 0,04 $, ou les frais de Meta refacturés au réel dans ces pays, comme le font respond.io et Wati partout.

### Trois règles à écrire dans le contrat

1. **Une conversation compte 20 messages de l'agent au plus.** Au-delà, une seconde est comptée. Sans cette borne, un courtier qui travaille toute la journée avec son agent coûte 0,40 $ de modèle et autant de Meta pour une seule conversation vendue.
2. **Les gabarits de marketing ne sont pas compris.** Meta les facture 0,06 à 0,14 $ l'un en Europe : ils se vendent à part, au réel plus 20 %.
3. **Le prix suit la carte de Meta.** Une clause permet de réviser le prix de la conversation si Meta change ses tarifs de plus de 20 %.

### La mise en service

Un nouveau client se crée en moins d'une journée quand son pack métier existe. À 990, la mise en service paie cette journée, le numéro chez Meta et l'approbation des gabarits, et reste sous les 1 500 à 2 000 $ des spécialistes américains. À 2 500, elle comprend le branchement des outils du client (son site, son logiciel de gestion). Un pack pour un nouveau métier se vend sur devis, à partir de 7 500 : c'est le bas de la fourchette des agences françaises.

## Les options d'hébergement

**La zone suisse.** Elle coûte 263 € par mois à MEGGA dès le premier client (Exoscale), partagés ensuite. Le marché facture la résidence des données 10 % de plus, et jusqu'à 75 % quand un engagement de service et le support y sont liés. Proposition : 20 % du forfait, avec un minimum de 150 par mois, comprise à partir de Business. Deux clients au minimum couvrent le serveur.

**L'installation chez le client.** Elle oblige à soutenir deux versions, à livrer un correctif de sécurité par mois et à suivre chaque installation. Aucun concurrent n'en publie le prix ; elle se vend sur devis, avec des planchers de 25 000 à 150 000 $ par an chez les éditeurs pour grands comptes. Proposition : une licence à partir de 2 500 par mois sur contrat d'un an, 7 500 d'installation, les modèles payés par le client sur ses propres comptes. À 30 000 par an, MEGGA est au bas du marché et reste accessible à une PME.

**La disponibilité.** La revue du clone recommande un objectif publié sans dédommagement au lancement. La même règle vaut ici : un engagement dédommagé se réserve au forfait Entreprise.

## Ce qui reste à mesurer et à décider

À mesurer, dans le relevé de l'atelier et celui du clone, avant de publier un prix :

- le nombre de tours, d'appels et de messages d'une conversation réelle chez Four Seasons Properties, visiteurs et courtiers séparés ;
- la part des conversations avec vocaux ;
- le coût réel d'un crédit du clone, par genre de tâche ;
- la carte tarifaire de Meta au 01.01.2027, en euros.

À décider par Julien :

1. Les quatre forfaits d'entreprise et leurs prix.
2. Meta compris dans le prix partout, ou un supplément en Allemagne et dans les pays chers.
3. La borne de 20 messages par conversation.
4. La mise en service payante (990 et 2 500), ou offerte pour un engagement d'un an.
5. Le prix de la zone suisse et celui de l'installation chez le client.
6. Pour le clone : essayer ou non un palier à 50.

## Les sources

Prix relevés le 22.12.2026. Les fournisseurs : [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing), [ElevenLabs](https://elevenlabs.io/pricing/api), [Meta](https://developers.facebook.com/docs/whatsapp/pricing) pour les règles et [un relevé tiers](https://www.eesel.ai/blog/whatsapp-business-api-pricing) pour les montants, [Cloudflare](https://developers.cloudflare.com/containers/pricing/), [Stripe](https://stripe.com/fr/pricing/local-payment-methods), [Stripe Billing](https://stripe.com/billing/pricing).

Les concurrents des agents d'entreprise : [Intercom](https://www.intercom.com/pricing), [Zendesk](https://www.zendesk.fr/pricing/), [Salesforce](https://www.salesforce.com/agentforce/pricing/), [HubSpot](https://www.hubspot.com/pricing/service), [Gorgias](https://www.gorgias.com/pricing), [Freshworks](https://www.freshworks.com/freshdesk/pricing/), [Botpress](https://botpress.com/pricing), [Zoko](https://www.zoko.io/pricing), [Landbot](https://landbot.io/pricing), [Wati](https://www.wati.io/pricing/), [Trengo](https://trengo.com/prices), [respond.io](https://respond.io/pricing). De source tierce : [Structurely](https://www.g2.com/products/structurely/pricing), [Lofty](https://www.luxurypresence.com/blogs/lofty-pricing/), [Limova](https://www.impli.fr/comparatif/agent-ia-entreprise), [les agences françaises](https://fenxi.fr/blog/prix-agent-ia/), [les primes de résidence](https://www.digitalapplied.com/blog/ai-data-residency-cost-premiums-reference).

Les concurrents du clone : [ChatGPT](https://chatgpt.com/pricing/), [Claude](https://claude.com/pricing), [Google](https://gemini.google/subscriptions/), [Lindy](https://www.lindy.ai/pricing), [Gumloop](https://docs.gumloop.com/core-concepts/credits), [Fyxer](https://www.fyxer.com/pricing), [Jace](https://jace.ai/pricing), [Shortwave](https://www.shortwave.com/pricing/), [Martin](https://www.trymartin.com/pricing), [Poke](https://poke.com/pricing), [Dust](https://dust.tt/home/pricing). De source tierce : [Manus](https://www.usecarly.com/blog/manus-pricing/). La conversion des essais : [ChartMogul](https://chartmogul.com/reports/saas-conversion-report/).
