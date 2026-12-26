# 10. Les tarifs

Demande de Thomas (24.11.2026), qui remplace la grille du 21.11.2026 :

1. **Trois abonnements mensuels : Plus (20), Pro (100), Ultra (200).**
2. **Une offre à l'usage (« pay as you go »)**, à la fois **seule**, sans abonnement, et **en option sur chaque abonnement** : quand ses crédits du mois sont épuisés, le clone continue, à l'usage, au lieu de s'arrêter.
3. **Chaque abonnement doit être plus intéressant que l'usage**, quel que soit le montant payé dans le mois.
4. **Plus d'offre gratuite ni d'offre Local.** Un essai remplace le gratuit. La conception de Local reste dans [11-offre-locale.md](11-offre-locale.md), pour plus tard.

La grille doit être rentable pour MEGGA et attirante pour le client. Elle est calculée sur **ce que le clone fait vraiment aujourd'hui** : le code de `clone/` (lots C1 à C4.6), les prix réglés dans la passerelle (`clone/passerelle/wrangler.jsonc`) et le coût d'ingestion mesuré en C3 ([17-essais-c3.md](17-essais-c3.md)). Ce qui n'a pas encore été mesuré sur de vrais titulaires est marqué comme hypothèse, et se recale dès que le relevé chiffré en a les chiffres.

## Ce qui est appliqué, et ce qui ne l'est pas (08.12.2026)

La grille de ce fichier a été adoptée le 29.11.2026 et codée depuis. **La source unique des prix est `clone/commun/offres.ts`** (`PRIX`, `ESSAI`, `PRIX_CREDIT_MILLIEMES`, `PAQUETS`, `TRANCHE`, `PLAFONDS_USAGE`), et la porte qui les applique est décrite dans [26-paiement.md](26-paiement.md) ; le catalogue de Stripe en est la copie (`clone/outils/catalogue-stripe.mjs`). Ce fichier garde le calcul qui justifie ces prix, pas les prix eux-mêmes : en cas d'écart, `offres.ts` et 26 font foi.

Quatre points de ce fichier ne sont pas ce que le code fait :

- **L'usage seul, sans abonnement, n'existe pas.** `clone/src/porte/paiement.ts` le refuse (« usage : seulement pour un abonné », 409) : l'usage est une option réservée à un abonné payant. La porte l'accepte dans les états `actif`, `impaye` et `pause`, jamais pendant l'essai ; l'achat d'un paquet, lui, demande l'état `actif`. Le porte-monnaie payé d'avance n'est pas codé. La colonne « à l'usage seul » des tables qui suivent sert de comparaison, et c'est elle qui justifie le prix des crédits ; elle ne décrit aucune offre en vente.
- **Les paquets de crédits n'ont pas disparu.** Ils ont été gardés et élargis à 100, 500 et 1 000 crédits (`PAQUETS`), achetés avec la carte enregistrée, sans péremption, à côté de l'usage.
- **L'essai donne les fonctions de l'offre choisie**, pas celles de Plus : « Essayer Pro » donne la réflexion approfondie. Sa dépense est bornée à 1 $ par jour en modèles et 1 000 mails triés, et un essai par personne se tient par l'empreinte de l'adresse avant l'essai, par celle de la carte après, gardées même après un effacement, pas par un téléphone vérifié.
- **L'avertissement avant le plafond de dépense n'est pas codé.** Le clone s'arrête au plafond du mois et le dit à ce moment-là. L'alerte à 80 % qui existe porte sur la jauge des crédits de l'offre (`SEUIL_RESTE`, `clone/commun/offres.ts`), pas sur le montant dépensé à l'usage ; et la console retire même cet avis quand l'usage est allumé (`console/src/lib/clone-paiement.ts`), c'est-à-dire dans le seul mode où l'argent part, ne laissant que le courriel. Le plafond « aucun » est par ailleurs un choix offert au titulaire (`PLAFONDS_USAGE` contient `null`) : la promesse « pas de mauvaise surprise » ne vaut que pour qui en garde un.

## La grille en bref

Les mêmes chiffres dans les trois devises : **dollars hors taxes** aux États-Unis, **euros TTC** en Europe, **francs suisses TTC** en Suisse. Paiement sur le web seulement (Stripe) : pas d'achat dans les magasins d'applications, qui prennent 15 à 30 %.

| | **À l'usage** | **Plus** | **Pro** | **Ultra** |
|---|---|---|---|---|
| Prix par mois | 0, on paie ce qu'on consomme | 20 | 100 | 200 |
| À l'année (deux mois offerts) | | 199, soit 16,58 par mois | 990, soit 82,50 par mois | 1 990, soit 165,83 par mois |
| Crédits compris | aucun | 400 | 2 000 | 4 500 |
| Prix d'un crédit compris | | 5 centimes | 5 centimes | 4,4 centimes |
| **Le crédit au-delà, à l'usage** | **8 centimes** | **6 centimes** | **5,5 centimes** | **5 centimes** |
| Ça représente (crédits compris) | | environ 9 tâches par jour | le travail courant d'un indépendant | presque tout déléguer |
| Temps de travail rendu par mois (estimation) | 3 minutes par crédit | environ 20 h | environ 100 h | environ 225 h |
| Mails triés compris | aucun (25 mails = 1 crédit) | 2 000 | 6 000 | 10 000 |
| Comptes branchés | tous ceux du catalogue | tous | tous | tous |
| Historique lu à l'onboarding | 12 mois | 12 mois | complet | complet |
| Tâches menées en même temps | 1 | 1 | 3 | 10 |
| Réflexion approfondie | non | non | oui | oui |
| Navigateur dans le cloud (C6) | oui | oui | oui, prioritaire | oui, tâches en parallèle |
| Vocaux (C7) | voix neutre | voix neutre | sa voix clonée | sa voix clonée |
| Appels téléphoniques (C7) | non | non | oui | oui |
| App sur l'ordinateur (C8) | non | non | oui | oui |
| Avatar vidéo (C9) | non | non | non | oui |
| Deux clones séparés (pro et perso) | non | non | non | oui |
| Disponibilité visée | 99,5 % | 99,5 % | 99,9 % | 99,9 %, prioritaire |
| Support | courriel | courriel | prioritaire | dédié |

Dans toutes les offres : le portrait, la mémoire, les règles, « À valider », le journal, l'export, l'oubli, l'autonomie réglable par domaine. Les droits du RGPD et de la nLPD (voir, corriger, exporter, effacer) ne sont jamais une option.

**Aucune offre ne nomme de modèle** (décision de Thomas du 21.11.2026) : le titulaire voit son clone et des crédits. Les modèles cités ici servent au calcul des coûts, pas à la vente.

## L'usage : seul ou en continuité d'un abonnement

### Seul, sans abonnement (conçu, pas codé)

Non codé à ce jour : l'usage est réservé à un abonné payant (voir plus haut). Ce qui suit est la conception, gardée pour le jour où elle sera reprise.

Pour qui veut essayer sans s'engager, ou se sert du clone par à-coups. Chaque crédit coûte **8 centimes**. Tout se paie en crédits, puisque rien n'est compris : une tâche, 1 crédit ; le tri, 1 crédit pour 25 mails ; le point du jour, 1 crédit. La consolidation de nuit et la mémoire restent comprises : elles ne tournent que les jours où le clone a travaillé.

Le titulaire charge un **porte-monnaie d'avance** (10 au moins), et choisit un rechargement automatique ou non. Pas de dette possible : un porte-monnaie vide met le clone en veille, il ne perd rien de ce qu'il sait.

### En continuité d'un abonnement

Une option que le titulaire active lui-même, dans l'app : **« Continuer à l'usage quand mes crédits sont épuisés »**. Sans elle, le clone s'arrête de travailler à la fin de la jauge, comme aujourd'hui (il garde le tri dans la limite de l'offre, la mémoire, et répond qu'il attend le mois suivant).

Avec elle :

- les crédits au-delà coûtent **6 centimes en Plus, 5,5 en Pro, 5 en Ultra** ;
- le tri au-delà de la limite de l'offre continue aussi : 1 crédit pour 25 mails ;
- le titulaire fixe **un plafond de dépense du mois** (par défaut, le prix de son abonnement : Plus peut dépenser 20 de plus, Pro 100, Ultra 200) ; le clone s'arrête au plafond et le dit à ce moment-là (prévenir avant reste à coder, voir plus haut) ;
- le dépassement se prélève **d'avance, par tranches de 10 crédits** (`TRANCHE`) : la tranche est payée quand le clone l'entame, par une facture Stripe de 0,50 à 0,60 selon l'offre. Le client paie toujours avant nous ([13-architecture-mondiale.md](13-architecture-mondiale.md), « La trésorerie ») ;
- **le clone propose l'offre du dessus** dès qu'elle reviendrait moins cher au titulaire pour ce qu'il consomme (un abonné Plus qui dépense 100 dans le mois a moins de crédits qu'un abonné Pro, voir plus bas).

C'est ce qui a remplacé la recharge unique de 100 crédits de l'ancienne grille. Les paquets achetés d'un coup ont été gardés et élargis à 100, 500 et 1 000 crédits (`PAQUETS`), à côté de l'usage : ils ne périment pas.

### L'abonnement est toujours plus intéressant que l'usage

Exigence de Thomas : pour chaque montant payé dans le mois, l'abonnement donne plus. Les crédits obtenus selon ce que le titulaire paie au total (abonnement plus dépassement) :

| Payé dans le mois | À l'usage seul (8 c) | Plus et dépassement (6 c) | Pro et dépassement (5,5 c) | Ultra et dépassement (5 c) |
|---|---|---|---|---|
| 10 | 125 | | | |
| 20 | 250 | **400** | | |
| 50 | 625 | **900** | | |
| 100 | 1 250 | 1 733 | **2 000** | |
| 150 | 1 875 | 2 567 | **2 909** | |
| 200 | 2 500 | 3 400 | 3 818 | **4 500** |
| 500 | 6 250 | 8 400 | 9 273 | **10 500** |
| 1 000 | 12 500 | 16 733 | 18 364 | **20 500** |

À chaque montant, **le meilleur choix est l'abonnement le plus haut qu'on peut se payer**, et chaque abonnement bat l'usage seul : de 34 % de crédits en plus (Plus, à 1 000 payés) à 80 % (Ultra, à 200 payés). Le dépassement d'une offre ne rattrape jamais l'offre du dessus : c'est ce qui rend la montée en gamme naturelle.

La règle derrière la table, à garder si les prix bougent : **le crédit compris d'une offre coûte moins cher que son crédit au-delà, qui coûte moins cher que celui de l'offre du dessous, et tous moins que l'usage seul.**

## L'essai remplace le gratuit

- **50 crédits offerts à l'inscription**, valables 14 jours, avec les fonctions de l'offre choisie (« Essayer Pro » donne la réflexion approfondie), et une dépense bornée à 1 $ par jour en modèles et 1 000 mails triés (`ESSAI`). Les 9 brouillons du premier service (`BROUILLONS_OFFERTS`, [03-onboarding.md](03-onboarding.md)) et le jeu « Qui a écrit ça ? » y sont.
- **La carte est demandée à l'inscription**, rien n'est prélevé pendant l'essai. À la fin, le titulaire choisit une offre ou l'usage ; sans choix, le clone se met en veille et ses données suivent la règle d'oubli (effacement après 12 mois d'inactivité, avec un avertissement avant).
- **Un essai par personne**, en deux temps : avant l'essai, l'empreinte de l'adresse ferme la porte (`essaiPossible`, `clone/src/porte/paiement.ts`) ; celle de la carte n'est lue qu'une fois l'essai ouvert (`appliquer`), et annule alors l'abonnement si cette carte a déjà servi. Les deux sont gardées même après un effacement : la table `essais` n'efface jamais une ligne (`0005_paiement.sql`, confirmé par `0011_effacement.sql`). L'adresse n'est que mise en minuscules : les alias en `+`, et les points chez Gmail, comptent donc pour des personnes différentes. La borne qui tient vraiment le coût est le nombre d'essais du mois (`PLACES_GRATUITES`, 1 000 aujourd'hui), et elle est commune à tout le monde : qui la brûle ferme l'essai pour les suivants jusqu'au mois d'après. L'épuiser ne coûte rien, parce que la ligne du courriel est écrite dès l'ouverture de l'essai, avant que la carte soit lue : une même carte derrière mille alias prend mille places sans consommer un crédit. L'abonnement annulé par la carte, lui, n'accorde jamais les 50 crédits. **La durée de conservation de ces empreintes et sa base juridique ne sont écrites nulle part**, et la page publiée promet que tout a disparu sous 30 jours, les factures exceptées (`site/public/confidentialite/index.html`), ce que ces deux empreintes contredisent. À reprendre avec le juriste, des deux côtés.
- **Coût d'un essai** : environ 2,60 $ dans le cas courant (les 50 crédits, l'ingestion de la boîte, 14 jours de tri, les 9 brouillons) ; `ESSAI` le borne à 1 $ par jour en modèles, soit 14 $ au pire. Avec une carte demandée, on peut viser 25 à 40 % d'essais qui deviennent payants : un payant coûte alors 7 à 10 $ d'essais, rendus par sa marge dès le premier ou le deuxième mois.

**Ce qui change par rapport à 13** : la valve du gratuit (des places gratuites calculées sur la marge du mois) n'a plus d'objet. La part des plafonds réservée aux gratuits dans la passerelle (`PART_GRATUIT`) devient celle des essais. Le seul coût sans recette est l'essai. Ce qui le borne vraiment est le nombre d'essais ouverts dans le mois (`PLACES_GRATUITES`), les deux empreintes ne tenant qu'imparfaitement (voir plus haut).

## Ce que coûte un clone, sur la technique réelle

### La technique qui coûte

| Brique | Ce qui tourne | Prix | Source |
|---|---|---|---|
| Instance du titulaire | un Durable Object Cloudflare, sa base SQLite, ses alarmes | environ 0,08 $ par mois actif, 0,01 $ endormi | [13](13-architecture-mondiale.md), [14](14-verifications-c1.md) |
| Modèle maison petit (tri, extraction) | `@cf/openai/gpt-oss-20b` sur Workers AI | 0,20 $ en entrée, 0,30 $ en sortie, par million de jetons ; pas de remise de cache | relevé le 22.11.2026, réglé dans la passerelle |
| Modèle maison grand (données sensibles, niveau strict) | `@cf/openai/gpt-oss-120b` | 0,35 $ / 0,75 $ | idem |
| Vecteurs | `@cf/baai/bge-m3` | 0,0118 $ par million de jetons | idem |
| Modèle maison de vision (images jointes) | `@cf/qwen/qwen3.8-27b`, sans rétention, réflexion coupée | 0,45 $ / 3,20 $ ; cache lu 0,05 $ | relevé le 06.12.2026, décision de Julien du même jour (lot H) |
| Palier léger (tout ce qui sort commence là) | Claude Haiku 5.5 | 0,10 $ / 0,50 $ ; cache lu 0,01 $ ; 0,50 $ / 2,50 $ au-delà de 100 000 jetons lus | prix d'Anthropic, relevés le 23.11.2026 |
| Palier standard (texte dans le style du titulaire, écriture en son nom, échec du léger) | Claude Sonnet 5.5 | 2 $ / 10 $ ; cache lu 0,10 $ | idem |
| Palier difficile (Pro et Ultra, à 5 crédits) | Claude Opus 5.5 | 4 $ / 20 $ ; cache lu 0,20 $ | idem |
| Les mêmes paliers chez Google, second fournisseur | Gemini 3.5 Flash Lite, 4 Hydrogen, 4 Carbon | 0,30 $ / 2,50 $ ; 1,50 $ / 7,50 $ ; 4 $ / 20 $ | relevés le 03.12.2026, décision de Julien du même jour |
| Écriture du cache | | 1,25 fois le prix d'entrée | idem |
| Gmail, Agenda, Outlook | nos connecteurs directs (C2.2, C4.5) | API gratuites | décisions de Julien des 22 et 23.11.2026 |
| Autres services | serveurs MCP du catalogue (C4.6b) | sans frais par appel pour MEGGA (hypothèse, à vérifier service par service) | |
| Dictée de l'onboarding | la transcription en direct, `clone/src/porte/dictee.ts` | 0,22 $ l'heure, facturé à la seconde sans minimum, sur l'audio envoyé ; au plus 300 s par titulaire et par jour (`PLAFOND_COMPTE_S`), soit 0,018 $ | page de prix du service, lue le 20.12.2026 |
| Navigateur (C6) | Browser Rendering de Cloudflare | 0,09 $ l'heure au-delà de 10 heures | [14](14-verifications-c1.md) |
| Paiement | Stripe, avec le calcul des taxes | environ 3 % plus 0,30 $ par prélèvement (cartes européennes moins chères) | ordre de grandeur |
| TVA | | 20 % pris comme cas défavorable en Europe (8,1 % en Suisse) | |

WhatsApp est mis de côté depuis le 22.11.2026 ([15-deploiement.md](15-deploiement.md)) : son coût (environ 0,90 $ par mois pour le point du jour) sort du calcul jusqu'à son retour.

### Une tâche, appel par appel

Le moteur (`clone/src/titulaire/moteur.ts`) mène une tâche en plusieurs appels au modèle (8 au plus ; 3 en général : lire, décider, agir et vérifier). Chaque appel porte :

- **les consignes stables** (identité, règles, style, faits confirmés) et **les outils** : environ 7 000 jetons, gardés en cache ;
- **le dossier du tour** (`BUDGET_DOSSIER`, environ 1 500 jetons), en cache aussi ;
- **la conversation de la tâche** (la demande, les mails lus, les réponses des outils) : environ 2 500 jetons en moyenne par appel, hors cache ;
- **la réponse**, réflexion comprise : environ 500 jetons sur le léger, 800 sur le standard (effort moyen, réglé dans `passerelle/src/exterieur.ts`).

Le cache de Claude dure 5 minutes : un titulaire envoie rarement deux tâches aussi vite, donc chaque tâche paie l'écriture du cache une fois. C'est compté.

| Route | Une tâche (3 appels) | Ce qui pèse |
|---|---|---|
| Modèle maison grand | environ 0,013 $ | pas de remise de cache sur Workers AI : tout est relu au prix plein |
| Palier léger | environ 0,003 $ | le moins cher de tous, grâce au cache |
| Palier standard (avec l'essai du léger écarté avant lui) | environ 0,065 $ | la réflexion et la sortie (0,024 $), l'écriture du cache (0,021 $) |
| Palier difficile | environ 0,127 $ | compté 5 crédits |

**Deux constats** :

1. **Le léger coûte quatre fois moins que le modèle maison grand.** La confidentialité ([12-confidentialite.md](12-confidentialite.md)) a donc un prix : une tâche sensible coûte plus cher qu'une tâche neutre. Ce n'est pas un problème de marge (0,013 $ reste sous le crédit), mais c'est à savoir avant de croire que « maison » veut dire « moins cher ».
2. **Le standard fait presque tout le coût.** Aujourd'hui, un brouillon dans le style du titulaire part d'emblée au standard, et toute écriture en son nom y monte. Or c'est le cœur du produit : répondre à ses mails comme lui.

### Le coût moyen d'un crédit

| Mélange des tâches | Maison | Léger | Standard | Coût d'une tâche |
|---|---|---|---|---|
| **Au lancement** (le style au standard) | 30 % | 25 % | 45 % | environ 0,034 $ |
| **Visé après C5** (le jeu montre que le léger tient le style) | 30 % | 50 % | 20 % | environ 0,018 $ |
| Titulaire en niveau strict (rien ne sort) | 100 % | | | environ 0,013 $ |

À 0,034 $ la tâche pour 1 crédit vendu 5 centimes TTC (4,0 centimes nets en Europe), la marge disparaît presque au plafond. D'où **une règle de poids au lancement** :

| Genre de tâche | Crédits au lancement | Crédits quand le léger tient le style |
|---|---|---|
| Une tâche (trier, résumer, chercher, caler un rendez-vous, remplir par un connecteur) | 1 | 1 |
| **Une réponse ou un message écrit dans son style, ou envoyé en son nom** | **2** | **1** |
| Une tâche qui demande une réflexion approfondie | 5 | 5 |
| Une démarche sur un site sans API (C6) | 6 | à mesurer |
| Une minute de vocal, d'appel, de vidéo (C7, C9) | 4, 6, 50 | hypothèses à chiffrer dans leurs lots |
| Tri, point du jour, consolidation, mémoire | compris dans la limite de l'offre | idem |

Avec ces poids, **un crédit coûte environ 2,3 centimes au lancement**, puis **environ 1,8 centime** quand le style passe au léger. Ce jour-là, le titulaire voit ses messages passer à 1 crédit : il gagne, et la marge ne bouge pas. C'est le principe de l'ancienne grille, gardé : **on change le poids d'une tâche, jamais le prix des offres.**

Avec ces poids, 400 crédits font environ **275 tâches par mois**, soit 9 par jour.

**Trois leviers pour baisser le standard**, à essayer dans le relevé chiffré avant d'y toucher :

- l'effort bas sur les brouillons (moins de réflexion, donc moins de sortie) ;
- le cache sur la conversation de la tâche, pas seulement sur les consignes ;
- le jeu « Qui a écrit ça ? » joué avec le léger, pour savoir quand il tient le style (C5).

### Ce que les prix ont changé dans l'architecture

Quatre conséquences tirées de ces coûts le 24.11.2026, avec leur état au 08.12.

1. **Gmail, Google Agenda et Outlook en direct, pas par Composio.** Ce sont les connecteurs qui servent le plus, des milliers d'appels par titulaire et par mois. Au prix d'alors, 4 $ les 1 000 appels, ils coûteraient plusieurs dollars par mois à chaque titulaire. Fait : le relais appelle lui-même l'API de Google et Microsoft Graph (`clone/relais/src/index.ts`, `clone/relais/src/microsoft.ts` ; les portées et le contrat sont dans `clone/commun/relais.ts`, « Outlook et son agenda, par Microsoft Graph, sur le modèle de Google »). Composio ne sert plus que pour la longue traîne, par une seule clé de projet où chaque titulaire n'est qu'un identifiant opaque (`clone/relais/src/composio.ts`, lot C4.6c). Le plafond d'appels par offre est fait lui aussi : 500 par mois en Plus, 3 000 en Pro, 10 000 en Ultra (`PLAFONDS` et `appeler`, `clone/src/titulaire/tiers.ts` ; choix de Julien du 23.11.2026). Il compte les appels d'outils tiers, MCP et Composio compris, et eux seuls : les appels directs à Gmail, à l'agenda et à Graph n'y entrent pas, puisque ce sont eux qui se comptent par milliers.
2. **Le batch pour tout ce qui peut attendre** : l'ingestion, la consolidation de nuit, le choix des exemples de style, à moitié prix. Pas fait : aucun appel au modèle ne part en batch aujourd'hui. C'est la plus grosse économie encore sur la table.
3. **Le point du jour dans l'app d'abord**, parce qu'un message de modèle sur WhatsApp coûte 0,03 $ par jour et par titulaire. Sans objet pour l'instant : WhatsApp est mis de côté depuis le 22.11.2026 et son coût sort du calcul (voir plus haut). La raison d'origine, réserver ce canal aux offres payantes, est tombée avec l'offre gratuite.
4. **La voix Flash par défaut** pour les vocaux du quotidien, la voix la plus fidèle pour les messages qui comptent. Pas fait : la voix arrive avec C7.

### Ce qui est compris dans chaque offre

| Poste | Plus | Pro | Ultra | Calcul |
|---|---|---|---|---|
| Instance | 0,08 $ | 0,08 $ | 0,08 $ | 13 |
| Tri des mails (modèle maison petit, environ 0,0004 $ le mail) | 0,80 $ | 2,40 $ | 4,00 $ | hypothèse : 1 500 jetons par mail |
| Point du jour et consolidation de nuit | 0,60 $ | 0,60 $ | 0,60 $ | environ 0,01 $ chacun par jour |
| Ingestion de la boîte, lissée sur 12 mois | 0,04 $ | 0,04 $ | 0,04 $ | mesurée en C3 : 0,196 $ pour 4 000 mails, plafond 0,50 $ |
| **Coût fixe du mois** | **1,52 $** | **3,12 $** | **4,72 $** | |

## La rentabilité

« Plafond » : le titulaire consomme tous ses crédits et tous ses mails triés. « Typique » : 40 % des crédits, l'usage courant des abonnements grand public. Le revenu net, c'est le prix moins la TVA (en Europe) et les frais de paiement. Le crédit coûte 2,3 centimes (lancement, avec les poids plus haut).

| Offre | Revenu net Europe (TTC) | Revenu net États-Unis (HT) | Coût au plafond | Marge au plafond (Europe / États-Unis) | Coût typique | Marge typique (Europe / États-Unis) |
|---|---|---|---|---|---|---|
| Plus | 15,77 $ | 19,10 $ | 10,72 $ | 32 % / 44 % | 5,20 $ | **67 % / 73 %** |
| Pro | 80,03 $ | 96,70 $ | 49,12 $ | 39 % / 49 % | 21,52 $ | **73 % / 78 %** |
| Ultra | 160,37 $ | 193,70 $ | 108,22 $ | 33 % / 44 % | 46,12 $ | **71 % / 76 %** |

**Le dépassement**, marge par crédit au coût de lancement, les frais comptés comme partout ailleurs dans ce fichier : 3 % du montant encaissé, plus 0,30 $ par prélèvement. Ce sont les 0,30 $ qui décident, parce qu'ils se paient à chaque fois. Une tranche de 10 crédits est une facture de 0,50 à 0,60, sur laquelle ils pèsent la moitié, et 60 % en Ultra. Les deux colonnes de droite donnent le même dépassement prélevé en une seule fois.

| | Prix | Net Europe par tranche de 10 | Marge par tranche | Net Europe en un prélèvement | Marge en un prélèvement |
|---|---|---|---|---|---|
| Au-delà de Plus | 6 c | 1,8 c | **-26 %** | 4,8 c | 52 % |
| Au-delà de Pro | 5,5 c | 1,4 c | **-62 %** | 4,4 c | 48 % |
| Au-delà d'Ultra | 5 c | 1,0 c | **-126 %** | 4,0 c | 43 % |

Aux États-Unis (hors taxes), la tranche de 10 crédits laisse 18 % au-delà de Plus, 2 % au-delà de Pro et -24 % au-delà d'Ultra ; le prélèvement unique laisse 60, 57 et 53 %.

**Tel qu'il est codé, le dépassement se vend à perte en Europe.** Le code prélève bien une tranche par facture Stripe payée dans la foulée (`facturer`, `clone/src/porte/achats.ts`), et s'attend lui-même à des centaines de tranches dans un mois (`clone/src/porte/argent.ts`). Le seuil de rentabilité est d'environ 12 crédits par tranche en Plus, 14 en Pro et 17 en Ultra : une tranche de 50 crédits (2,50 à 3 prélevés) rendrait 33 à 46 % de marge. C'est la question 4 posée à Julien, et elle se pose maintenant.

**L'usage seul** (8 c), s'il est codé un jour, se charge par porte-monnaie de 10 au moins : les 0,30 $ s'y diluent sur environ 125 crédits, d'où 6,2 c nets et 63 % de marge en Europe, 7,5 c et 69 % aux États-Unis.

**Même le titulaire qui consomme tout laisse une marge** (32 à 39 % en Europe). L'abonnement annuel (deux mois offerts) réduit le revenu net d'environ 17 % : au plafond, la marge reste positive (environ 19 à 26 % en Europe), et l'usage typique garde 61 à 68 %.

### L'abonnement annuel : deux mois offerts

Décision de Thomas (29.11.2026) : **l'année coûte un peu moins de dix mois**, soit **199 pour Plus, 990 pour Pro, 1 990 pour Ultra** (17 % de remise environ). La toile et le site, qui affichaient 192, 960 et 1 920 (20 % de remise), s'alignent sur ces prix. Deux raisons : « deux mois offerts » se comprend tout de suite, et la marge au plafond garde 3 points de plus.

Les crédits restent ceux du mois (400, 2 000, 4 500), rendus chaque mois : l'année ne donne pas 12 mois de crédits d'un coup, et un mois non consommé ne se reporte pas.

Marges en Europe (TTC, TVA à 20 %, frais de Stripe sur un seul prélèvement par an), crédit à 2,3 centimes :

| | Revenu net par mois (Plus / Pro / Ultra) | Marge typique | Marge au plafond |
|---|---|---|---|
| Mensuel | 15,77 / 80,03 / 160,37 $ | 67 / 73 / 71 % | 32 / 39 / 33 % |
| **Annuel à 199 / 990 / 1 990** | **13,30 / 66,25 / 133,19 $** | **61 / 68 / 65 %** | **19 / 26 / 19 %** |
| Annuel à 192 / 960 / 1 920 (écarté) | 12,83 / 64,24 / 128,51 $ | 59 / 67 / 64 % | 16 / 24 / 16 % |
| Annuel à 199 / 990 / 1 990, **sans les poids du lancement** (crédit à 3,4 centimes) | 13,30 / 66,25 / 133,19 $ | 48 / 54 / 51 % | **environ -14 / -7 / -18 %** |

**L'annuel est le premier touché par le cas qui casse la grille** (plus bas) : sans le poids de 2 crédits pour une réponse dans le style du titulaire, un abonné annuel qui consomme tout coûte plus qu'il ne rapporte. Raison de plus pour relire les poids chaque mois.

**La trésorerie** : l'argent de l'année arrive d'un coup, mais il paie douze mois de service. On le compte mois par mois (produits constatés d'avance), pas comme une recette du mois où il arrive.

**Le remboursement d'un annuel** (proposé, à valider avec le juriste) : on rend ce qui reste, une fois les mois entamés recomptés **au prix mensuel**. Un Plus annuel à 199 résilié après trois mois garde 3 × 20 = 60 et rend 139. Payer l'année pour se faire rembourser ensuite ne rapporte donc rien. Une erreur de notre part (double prélèvement, panne) se rembourse en entier. Tout remboursement passe par un avoir de Stripe, pour que la TVA suive.

**Le renouvellement** : un courriel avant chaque échéance annuelle, avec le prix et le lien pour résilier. En France, la loi Chatel l'impose (entre un et trois mois avant la date limite de résiliation) ; d'autres pays ont leurs règles, comme l'Allemagne, où un contrat reconduit se résilie ensuite à tout moment avec un mois de préavis. Le juriste fixe le délai par pays.

### Le cas qui casse la grille

**Si les poids du lancement ne sont pas appliqués** (la réponse dans son style comptée 1 crédit alors qu'elle part au standard), le crédit coûte 3,4 centimes : la marge au plafond tombe à **2 à 11 % en Europe** (1,7 % en Ultra, 4,1 % en Plus, 11,1 % en Pro), et le dépassement d'Ultra prélevé en une fois ne garde que 16 %. C'est Ultra, l'offre la plus exposée, et non Plus. C'est la condition de cette grille : **les poids suivent le coût mesuré**. Le relevé chiffré compte déjà le coût réel par tâche, par origine et par crédit (C4.4) : on le relit chaque mois, et le poids d'un genre de tâche change dès que son coût moyen sort de 2 à 2,5 centimes par crédit.

### Les garde-fous déjà dans le code

- **Le plafond de dépense par jour et par titulaire** (`plafondJour` dans `clone/commun/offres.ts` : 3 $ en Plus, 15 $ en Pro, 30 $ en Ultra) : contre une boucle, pas un tarif. Avec le dépassement, il passe au plus petit des deux : ce plafond, ou ce qui reste du plafond de dépense choisi par le titulaire.
- **Les plafonds du jour par fournisseur** dans la passerelle (50 $ chez Anthropic, 50 $ chez Google, 20 $ chez Workers AI pour l'instant) : à relever avec les payants.
- **La montée de palier ne change pas le prix pour le titulaire** : c'est l'affaire de MEGGA, d'où l'importance des poids.

### Les coûts fixes à couvrir

Pas de serveurs au lancement ([13-architecture-mondiale.md](13-architecture-mondiale.md)) : l'infrastructure fixe se compte en dizaines de dollars par mois. La marge paie l'équipe, le support, la validation de sécurité annuelle de Google pour Gmail, la vérification de MEGGA chez Microsoft, le juriste et l'AIPD, le test d'intrusion, l'assurance cyber. **Le seuil de rentabilité, c'est les coûts fixes du mois divisés par la marge d'un payant** : avec 80 % de Plus, 15 % de Pro et 5 % d'Ultra en usage typique, un payant laisse environ 23 $ par mois en Europe ; 50 000 $ de coûts fixes demandent donc environ 2 200 payants (exemple, pas une estimation des coûts fixes).

## La disponibilité et le temps rendu

Dans le cloud, le clone est **toujours allumé** : une instance qui dort ne coûte presque rien, et se réveille en quelques millisecondes. Ce qui change d'une offre à l'autre, c'est l'engagement, la priorité et le travail mené en parallèle.

| | À l'usage | Plus | Pro | Ultra |
|---|---|---|---|---|
| Disponibilité visée sur un mois | 99,5 % | **99,5 %** (3 h 36 d'arrêt au plus) | **99,9 %** (43 minutes au plus) | **99,9 %**, priorité absolue quand le système est chargé |
| Si l'engagement n'est pas tenu | aucun dédommagement | aucun dédommagement | 10 % des crédits du mois offerts | 20 % des crédits du mois offerts |
| Priorité dans les files | normale | normale | haute | la plus haute |

**Ce que « disponible » veut dire** : le clone répond dans l'app, et ses actions planifiées partent à l'heure. Ne comptent pas : la panne d'un service tiers (Gmail, un site), et une maintenance annoncée, rare, la nuit de la zone.

**Le temps rendu** suppose qu'un crédit évite environ 3 minutes de travail humain. C'est ce chiffre, plus que les crédits, qui parle au client : « environ 20 heures rendues par mois pour 20 ».

## Pourquoi c'est attirant pour le client

- **Les repères du marché** : les grands assistants d'IA grand public sont à 20 par mois, leurs offres intensives entre 100 et 200. Le clone s'y place, mais il **fait** le travail au lieu d'en parler.
- **Jamais bloqué en fin de mois** : avec l'option à l'usage, le clone continue au lieu de s'arrêter à la fin de la jauge. Il s'arrête au plafond que le titulaire a fixé, et le lui dit à ce moment-là. Tant que l'avertissement avant le plafond n'est pas codé, et tant que « aucun plafond » reste proposé, la facture sans surprise ne vaut que pour qui en garde un.
- **Jamais perdant à s'abonner** : à chaque montant, le meilleur abonnement donne 44 à 80 % de crédits de plus que l'usage seul, et le clone dit quand l'offre du dessus reviendrait moins cher.
- **Une porte d'entrée sans engagement** : l'essai, puis l'usage seul pour qui ne veut pas d'abonnement.
- **Le gain de crédits avec le temps** : quand le clone apprend le style de son titulaire, ses messages passent de 2 crédits à 1. Le même abonnement fait alors plus de travail.

## Le calendrier des offres

Les offres suivent les lots : on ne vend pas ce qui n'existe pas.

| Moment | Offres ouvertes |
|---|---|
| Version publique 1 (phase 0 de 13) | l'essai, l'usage seul et Plus, dès que Stripe est branché sur les crédits (C4) |
| Après C6 (navigateur) | Pro, avec la réflexion approfondie et le navigateur prioritaire |
| Après C7 (voix) | la voix clonée et les appels entrent dans Pro et Ultra ; Ultra ouvre |
| Après C9 (avatar) | l'avatar dans Ultra |

Un titulaire déjà abonné garde son prix quand l'offre s'enrichit.

## Ce que la grille a changé dans le code

Écrit depuis, dans la porte (lot 3 de l'audit, [26-paiement.md](26-paiement.md)) :

1. `clone/commun/offres.ts` : `plus`, `pro` et `ultra` sont les offres payantes (`PAYANTES`) ; `free` et `local` ne restent que pour les instances nées avant. Les prix au mois et à l'année, le prix du crédit au-delà par offre, les paquets, la tranche de 10 crédits, les plafonds de l'usage et le poids `style: 2` y sont.
2. Le paiement : `clone/src/porte/paiement.ts`, `achats.ts`, `argent.ts`, `stripe.ts` et la migration `0005_paiement.sql` (l'abonnement, l'essai et ses empreintes, les paquets, l'usage prélevé à la tranche).
3. La console : l'écran des offres avec sa bascule mois ou année (`console/src/app/clone/essai/offres.tsx`), puis « Forfait et crédits » avec l'achat d'un paquet, la bascule « continuer à l'usage » et le plafond du mois (`console/src/app/clone/(logiciel)/reglages/forfait.tsx`, `peutUsage`, `plafondDuMois`), sous 255 lignes d'essais (`console/tests/clone-forfait.test.ts`).

Pas encore fait :

4. **L'usage seul, sans abonnement**, et son porte-monnaie : à coder si la décision tient toujours.
5. **La passerelle** : `PART_GRATUIT` vaut encore 0,3 (`clone/passerelle/wrangler.jsonc`) et n'est pas devenue la part des essais ; les essais sont bornés ailleurs, par `PLACES_GRATUITES` dans la porte.

## Questions pour Julien

Ces questions sont celles du 24.11.2026, gardées telles quelles. Les décisions prises depuis, par Thomas le 29.11 et par Julien le 01.12, sont consignées dans [26-paiement.md](26-paiement.md), qui dit laquelle s'applique à quoi.

1. **La fin du gratuit** : la version publique 1 était prévue « Free seul », sans Stripe (décision du 22.11.2026). Avec cette grille, elle ouvre avec l'essai, l'usage seul et Plus, donc avec Stripe branché. D'accord pour décaler l'ouverture jusque-là, ou garder un gratuit d'attente le temps de brancher Stripe ?
2. **La carte demandée à l'essai** : meilleure conversion et moins d'abus, mais une porte d'entrée plus haute. D'accord ?
3. **Le poids de 2 crédits** pour une réponse dans le style du titulaire, jusqu'à ce que le léger tienne le style.
4. **La taille de la tranche du dépassement**, devenue urgente : la tranche de 10 crédits que le code applique coûte 0,30 $ de frais Stripe pour 0,50 à 0,60 prélevés, donc se vend à perte en Europe (voir « La rentabilité »). Trois sorties : une tranche plus grosse (50 crédits, soit 2,50 à 3 prélevés, qui rend 33 à 46 % de marge), le prélèvement en fin de mois sur la facture (moins de frais, mais un impayé possible), ou le dépassement pris sur un paquet acheté d'avance. Laquelle ?
5. Les prix en euros et en francs suisses TTC égaux aux prix en dollars hors taxes : d'accord (plus simple, moins de marge en Europe) ?
6. Les engagements de disponibilité (99,5 % pour l'usage et Plus, 99,9 % pour Pro et Ultra) et leurs dédommagements en crédits.
