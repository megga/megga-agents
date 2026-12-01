# Le support de MEGGA sur Intercom : ce qui part, ce qui reste

Écrit le 02.12.2026 par l'agent spécialiste Intercom, pour Julien et Thomas. Prix relevés en ligne le même jour.

**Le verdict.**
1. Non au « tout chez Intercom de A à Z » : Intercom ne sait pas tenir l'argent de MEGGA (crédits, usage avec plafond, pause pour impayé, essai unique, avoirs d'un annuel), et le moteur de la porte reste la seule source avec Stripe.
2. Oui à tout ce qui est conversation : accueil, e-mail support@megga.ai, Messenger dans app.megga.ai, Help Center, tickets, routage, Fin en première ligne, notes de satisfaction. Rien de tout cela n'est construit chez nous, et rien ne doit l'être.
3. La console garde ses gestes d'argent et de coupure (motif, accord d'un autre associé au-delà de 50, une clé par demande, journal) ; l'Inbox d'Intercom y renvoie par un lien.
4. Le gain réel n'est pas du code retiré (une centaine de lignes) mais du code qu'on n'écrira jamais (une boîte de support, une FAQ, un suivi de demandes) ; en échange, environ 500 à 700 lignes à écrire dans la porte et l'app.
5. L'espace reste celui d'aujourd'hui, au programme Early Stage (décision de Julien du 02.12.2026) : l'offre Advanced, le Messenger, le Help Center, les Workflows et les tickets compris, 300 résultats de Fin offerts par mois la première année, puis 0,99 $ chacun. Pas d'hébergement UE dans ce programme : la page Confidentialité doit le dire.

---

## 1. Fonction par fonction

| Fonction | Où ça vit | La frontière exacte | Source |
|---|---|---|---|
| Accueil des questions | Intercom | Toute question écrite au support arrive dans l'Inbox d'Intercom, quel que soit le canal. Aucun écran de support à construire dans la console. | fiche 08 § 1 ; fiche 06 « Vue d'ensemble des canaux » |
| E-mail support@megga.ai | Intercom | Reste routé par la règle de transfert actuelle (Julien ne la change pas). À ajouter : domaine megga.ai authentifié chez Intercom (deux CNAME et un DMARC) pour que les réponses partent de support@megga.ai. Workflows d'arrière-plan sur `Customer sends their first message` : étiquettes (facture, remboursement, essai, suppression), spam, assignation. | fiche 06 « Pour MEGGA » ; fiche 10 § 3 et « Pour MEGGA » |
| Messenger dans app.megga.ai | Partagé | Intercom affiche le Messenger ; la porte signe un JWT (HS256, `user_id` = l'identifiant opaque du titulaire, jamais l'e-mail seul, `exp` court) et l'app appelle `Intercom('shutdown')` à la déconnexion. Pas de Messenger sur les pages publiques de megga.ai au départ. | fiche 13 § 7 ; fiche 06 « Installer le Messenger » |
| Help Center | Intercom | Les 32 brouillons deviennent le Help Center (sur un sous-domaine de megga.ai, CNAME sans proxy). Textes de Julien : l'article qui cite « l'offre Free » est à refaire par lui. Fin exige au moins 10 articles publics actifs avant le chat. | fiche 14 § 11 ; fiche 04 « Pour MEGGA » |
| Tickets | Intercom | Type Customer « Facture et paiement » ; type Back-office « Remboursement » avec motif obligatoire à la fermeture ; type Tracker pour une panne qui touche beaucoup de titulaires. Le ticket porte la demande et son état, jamais la décision ni le paiement. | fiche 08 § 7 et « Pour MEGGA » |
| Réponses de Fin | Intercom | Fin répond depuis le Help Center, sur l'e-mail puis le Messenger. Règles d'escalade (pas de réponse de Fin, passage à un associé) pour : remboursement, impayé et pause, suppression de compte et données, plainte, sécurité. Limite stricte de résultats Fin réglée dans `Settings > Subscription > Usage`. Fin Memory gardée (décision 4 du 02.12.2026), à écrire dans la page Confidentialité. | fiche 03 § 2, § 7 ; fiche 01 § 7 |
| Questions de facture | Partagé | Fin lit l'état du titulaire par un Data connector en lecture seule vers une route de la porte (offre, état, fin de période, fin d'essai, attente, crédits restants), avec `Customer authentication` allumé (JWT dans le Messenger, code par e-mail sinon). Aucune écriture. Les modèles Stripe des Data connectors ne sont pas utilisés : ils liraient Stripe sans la porte, qui seule connaît les crédits. | fiche 03 § 10 ; fiche 12 § 2 et § 3 |
| Remboursement | MEGGA | Intercom recueille la demande (ticket Back-office, au besoin `Ask for input` pour qu'un associé réponde à Fin en une phrase). Le geste se fait dans la console : `POST /interne/admin/rembourser`, motif, accord d'un autre associé au-delà de 50, clé par demande, journal. Ni l'app Stripe d'Intercom (elle ne rembourse pas) ni un connecteur (il contournerait l'accord et le calcul des crédits rendus). | 26-paiement.md « Le contrat pour la console » ; argent-clones.ts ; fiche 12 § 2 |
| Crédits offerts | MEGGA | Console seule (`POST /interne/admin/credits`, 50, 100 ou 500, une clé par fenêtre). La clé d'administration ne va jamais chez Intercom. | 26-paiement.md ; porte/admin.ts |
| Portail Stripe | MEGGA | Le titulaire l'ouvre depuis l'app (`POST /paiement/portail`, preuve récente). Un article du Help Center dit où le trouver. La session ouverte par l'équipe (`/interne/admin/portail`) reste dans la console et ne s'envoie pas. | 26-paiement.md |
| Changement d'offre et résiliation | MEGGA | Par le portail Stripe depuis l'app ; Fin explique le chemin, ne le fait pas. Le moteur applique les règles (plafond d'usage, crédits gardés, avoir d'un annuel). | 26-paiement.md « Résiliation » |
| Identifiant de support (MG-XXXX-XXXX) | Partagé | Reste tiré et gardé par la console (`clone-support.ts`). Il devient un attribut du contact Intercom, signé dans le JWT, verrouillé par `Require verified updates`, et la clé d'un Quick Link de l'Inbox vers la fiche de la console. | clone-support.ts ; fiche 08 § 1 (Quick links) |
| Recherche d'un titulaire | Partagé | Depuis l'Inbox, le Quick Link ouvre la fiche par l'identifiant. La recherche de la console (identifiant, identifiant opaque, e-mail entier, 30 par heure, journal) reste pour les gestes ; la recherche par e-mail pourra partir quand tout le support passera par l'Inbox. | clones/chercher.tsx ; api/admin/clones/chercher |
| Coupure d'un agent | MEGGA | Console seule (`POST /interne/admin/couper`, une personne ; relancer, deux). Jamais un connecteur ni une Procedure. | 10-console.md « Décidé par Julien » ; 22-incidents § 3 |
| E-mails de cycle de vie (fin d'essai, renouvellement, paiement refusé, pause, alertes de crédits) | MEGGA | Ils naissent d'événements du moteur ; aucun Workflow d'Intercom ne démarre sur un événement extérieur, et les Series demandent Proactive Support Plus (99 $ par mois) plus l'envoi groupé facturé. Ils restent dans la porte, avec support@megga.ai en réponse. | fiche 10 § 1 ; fiche 01 § 4 et § 5 ; 26-paiement.md « Les e-mails » |
| Facturation elle-même | MEGGA et Stripe | Grille, essai, crédits, usage, pause, avoirs : la porte et Stripe, sans changement. | 26-paiement.md |
| Notifications d'incident | Partagé | L'information légale des titulaires part de MEGGA (app et e-mail, procédure du 22). Intercom sert à répondre à ceux qui écrivent : un ticket Tracker relie leurs conversations et envoie une seule réponse à tous. | 22-incidents § 4 ; fiche 08 § 7 |
| Ce que la console garde | MEGGA | L'écran Clones (fiche chiffrée, argent, remboursements et accords, crédits offerts, portail, coupure et relance, parrainage), le journal des gestes, les accès de support ouverts par le titulaire, les totaux et alertes de la plateforme. | 10-console.md ; admin/(espace)/clones |

---

## 2. La grille sur les quatre choix lourds

### A. Les gestes d'argent (remboursement, crédits offerts, portail) chez Intercom ?

| Critère | Réponse |
|---|---|
| Le métier | Cœur : chaque geste touche le moteur (un remboursement d'achat retire les crédits correspondants, un annuel ne rend jamais plus que les mois non commencés). |
| Ce qu'Intercom sait faire | L'app Stripe lit (client, abonnements, trois derniers paiements) et ne rembourse pas ; un Data connector peut appeler n'importe quelle route, `Loop in teammate` fait approuver par un humain, mais rien ne garantit que l'approbateur soit un autre associé que le demandeur (fiche 12 § 2, fiche 04 § 4). |
| Le code retiré | Aucun : la logique est dans la porte (argent.ts, 313 lignes) et serait encore appelée. La console perdrait au plus les écrans (gestes-argent.tsx, argent.tsx, environ 360 lignes) mais il faudrait réécrire l'accord à deux dans la porte. |
| La confidentialité | La clé d'administration de la porte serait rangée chez Intercom ; un jeton de connecteur ne se supprime plus une fois créé (fiche 12 § 3). |
| L'argent | La règle « motif, accord au-delà de 50, clé, journal » perdrait sa garantie. |
| Le coût | Nul en prix, élevé en risque. |
| La sortie | Facile aujourd'hui ; difficile si l'accord vivait dans des Procedures. |
| Le client | Rien de gagné : il attend la décision d'un associé de toute façon. |

**Verdict : MEGGA.** Intercom porte la demande (ticket Back-office), la console fait le geste.

### B. La boîte de support, l'e-mail, le Messenger, le Help Center chez Intercom ?

| Critère | Réponse |
|---|---|
| Le métier | Support autour du produit. |
| Ce qu'Intercom sait faire | Tout, nativement : Inbox, e-mail entrant et sortant, Messenger avec JWT, Help Center multilingue, tickets, CSAT. Workflows sur Advanced ou Expert seulement (fiche 10 § 2). |
| Le code retiré | Rien d'existant ; tout ce qu'on aurait dû construire (boîte, FAQ, suivi). À écrire : le JWT et le Messenger dans l'app (environ 150 lignes). |
| La confidentialité | Les messages écrits au support et leurs pièces jointes vivent chez Intercom tant que l'espace existe, sauf calendrier de suppression demandé ; région fixée à la création (fiche 13 § 1 et § 3). Ce sont des échanges de support, pas le contenu des agents. |
| L'argent | Sans objet. |
| Le coût | Deux sièges : 2 × 99 $ par mois (Advanced, mensuel) ou 2 × 85 $ (annuel). |
| La sortie | Les conversations s'exportent en JSON mais ne s'importent nulle part ; les articles s'exportent par l'API. |
| Le client | Une seule adresse, une réponse dans sa langue, un historique dans l'app. |

**Verdict : Intercom.**

### C. Fin qui lit l'état du compte (Data connector vers la porte) ?

| Critère | Réponse |
|---|---|
| Le métier | Support ; la donnée vient du cœur, en lecture. |
| Ce qu'Intercom sait faire | Connecteur HTTPS, champs restreints (`Manually restrict access`), `Customer authentication` par connecteur, 3 s de connexion et 30 s de réponse, journaux 14 jours (fiche 03 § 10). |
| Le code retiré | Aucun ; à écrire : une route de lecture dans la porte avec sa propre clé, lecture seule, réponse minimale (environ 120 lignes et ses essais). |
| La confidentialité | Que des états et des nombres ; tout champ renvoyé peut être répété au client (avertissement d'Intercom). Jamais le contenu de l'agent. |
| L'argent | Lecture seule : aucun geste possible. |
| Le coût | 0,99 $ par résolution, une fois par conversation. |
| La sortie | Une route à débrancher. |
| Le client | « Combien me reste-t-il de crédits ? » répondu à toute heure. |

**Verdict : partagé**, à ouvrir après le Help Center, avec une Condition après chaque appel et une Guidance qui interdit d'inventer.

### D. Les e-mails de cycle de vie chez Intercom ?

| Critère | Réponse |
|---|---|
| Le métier | Cœur : chaque e-mail suit un événement du moteur (fin d'essai à J-3, paiement refusé, pause à J+14, alertes de crédits). |
| Ce qu'Intercom sait faire | Les Workflows ne démarrent pas sur un événement extérieur ; seules les Series le font, avec Proactive Support Plus (99 $ par mois) et l'envoi groupé facturé par e-mail (fiche 10 § 1, fiche 01 § 5). |
| Le code retiré | Presque rien (courriels.ts, 95 lignes) ; il faudrait pousser chaque événement vers Intercom. |
| La confidentialité | Tous les titulaires deviendraient des contacts Intercom, même ceux qui n'écrivent jamais au support. |
| Le coût | 99 $ par mois plus l'envoi, pour un service qui marche. |
| La sortie | Plus chère : les textes et les règles vivraient chez Intercom. |
| Le client | Aucun gain. |

**Verdict : MEGGA.**

---

## 3. Ce que ça retire, ce qu'il faut écrire

**Retiré ou évité.**
- Évité : une boîte de support, un centre d'aide, un suivi de demandes, des réponses enregistrées, des notes de satisfaction, des rapports de support. Rien de cela n'existe dans la console : c'est le vrai gain.
- Retirable plus tard, une fois tout le support passé par l'Inbox : la recherche par e-mail de l'écran Clones (la part e-mail de `clone-support.ts`, de `clones/chercher.tsx` et de `api/admin/clones/chercher`, environ 100 lignes). La recherche par identifiant reste.
- Rien d'autre ne part : l'écran Clones (environ 760 lignes d'écrans), `argent-clones.ts` (326), `argent-clones-vue.ts` (232), les neuf routes de `api/admin/clones` (217) et la porte (`argent.ts`, `paiement.ts`, `abonnement.ts`) restent, parce qu'ils portent l'argent et la coupure.

**À écrire en échange (environ 500 à 700 lignes avec les essais).**

| Pièce | Où | Contenu |
|---|---|---|
| Le jeton du Messenger | porte | Une route de la session du titulaire qui rend un JWT HS256 signé avec le secret du Messenger : `user_id` (identifiant opaque), `email`, `exp` de 10 minutes, attributs `offre`, `etat`, `support` (MG-…), `langue`. Le secret en secret de la porte. |
| Le Messenger | app | Chargement avec `api_base` de la région, `intercom_user_jwt`, `language_override`, `shutdown` à la déconnexion et à l'effacement ; CSP élargie aux domaines d'Intercom. |
| L'état pour Fin | porte | `GET` en lecture seule, clé propre au connecteur (pas la clé d'administration), recherche par identifiant opaque ou par e-mail vérifié exact, réponse : offre, état, fin de période, fin d'essai, attente, crédits restants. |
| L'effacement | porte | À l'effacement d'un compte : effacer le contact Intercom et ses conversations par l'API (la suppression du contact est à vérifier en essai : fichiers joints, délai de grâce de 7 jours). |
| Le lien vers la console | console | Accepter `?support=MG-…` à l'ouverture de l'écran Clones (recherche notée au journal, comme aujourd'hui) pour le Quick Link de l'Inbox. |
| Réglages Intercom | Intercom | Workflows de routage, types de tickets, règles d'escalade, connecteur, limite stricte de Fin, verrouillage des attributs. Sans code. |

Pas de webhook d'Intercom vers MEGGA au départ : rien chez nous n'a besoin d'apprendre qu'une conversation s'ouvre.

---

## 4. Le coût mensuel

**Avec le programme Early Stage (choisi par Julien le 02.12.2026).** C'est l'offre Advanced au mois : 6 sièges complets, 6 sièges Copilot, 20 sièges lite, Proactive Support Plus et Pro compris, pour 30 $ par mois la première année, 451,50 $ la deuxième, 677,25 $ la troisième, puis le prix catalogue (fiche 01 § 8, https://www.intercom.com/help/en/articles/18297256-early-stage-program-30-per-month-in-year-1-96-off). Fin : 300 résultats offerts par mois la première année (150 la deuxième, 75 la troisième), puis 0,99 $ le résultat, sans remise.

**Le Messenger est compris, sans frais à l'usage.** Les conversations du Messenger (« Chats »), les bannières, les infobulles et les messages WhatsApp reçus sont gratuits sur toutes les offres ; seuls se paient à l'usage les SMS, les e-mails groupés, les WhatsApp envoyés, le téléphone et les « Messages Sent » (posts, visites guidées, push, carrousels, sondages) (https://www.intercom.com/help/en/articles/9061703-usage-based-channels). La sécurité du Messenger par JWT, les Workflows et le Help Center sont dans Advanced. Les réponses de l'équipe et de Fin par e-mail, dans une conversation, ne sont pas des e-mails groupés.

| Titulaires | Résolutions Fin par mois (hypothèses ci-dessous) | Année 1 | Année 2 | Année 3 |
|---|---|---|---|---|
| 100 | 5 | 30 $ | 451,50 $ | 677,25 $ |
| 1 000 | 50 | 30 $ | 451,50 $ | 677,25 $ |
| 10 000 | 300 | 30 $ | 600 $ environ (150 payées) | 900 $ environ (225 payées) |

Le programme interdit de réduire les 6 sièges ou de retirer les options incluses ; il exclut l'offre Expert (SSO, SLAs, multimarque) et l'hébergement régional ; la sortie vers une offre standard est irréversible.

**Pour mémoire, hors programme :**

Prix relevés le 02.12.2026, en dollars, hors taxe (Intercom perçoit la TVA suisse même en B2B, fiche 01 § 6) :
- Sièges complets au mois : Essential 39 $, Advanced 99 $, Expert 139 $ (https://www.intercom.com/help/en/articles/8205716-seats). La page des prix affiche 29 $, 85 $ et 132 $ sous « Pay annually », et 19 $ pour Essential avec une remise de 35 % aux nouveaux clients (https://www.intercom.com/pricing).
- Fin : 0,99 $ par résultat, une fois par conversation au plus, rien si Fin escalade ou si le client demande un humain (https://fin.ai/pricing). Pas de minimum avec le helpdesk d'Intercom.
- Pro (Operator et analyses) : à partir de 100 $ par mois et par espace, avec 500 conversations analysées et 6 000 crédits, puis 0,01 $ le crédit (les deux pages en ligne). Cela tranche la contradiction de la fiche 01 § 4 (0,20 $ par conversation contre 99 $ par paliers) : les deux chiffres de la fiche sont périmés, la fiche est à corriger.
- Copilot illimité : 35 $ par mois, 29 $ en annuel ; 10 conversations gratuites par mois et par siège.

Hypothèses : offre Advanced (les Workflows sont indispensables au routage et au code par e-mail), au mois ; 10 % des titulaires écrivent une fois par mois à 100 et 1 000 titulaires, 6 % à 10 000 ; Fin résout 50 % (Intercom annonce 76 % en moyenne) ; 2 sièges, 4 à 10 000 titulaires ; pas de Copilot payant ; Pro seulement à partir de 1 000 titulaires.

| Titulaires | Conversations | Résolutions Fin | Sièges | Fin | Pro | Total par mois |
|---|---|---|---|---|---|---|
| 100 | 10 | 5 | 198 $ | 5 $ | 0 | environ 203 $ |
| 1 000 | 100 | 50 | 198 $ | 50 $ | 100 $ | environ 348 $ |
| 10 000 | 600 | 300 | 396 $ | 297 $ | 100 $ | environ 793 $ |

En annuel, les sièges baissent d'environ 14 %. À dix fois le volume de contact (1 conversation par titulaire et par mois à 10 000), Fin coûterait environ 4 950 $ par mois : la limite stricte de résultats est la protection. Le prix d'un espace UE sur contrat n'est publié nulle part : il se négocie.

---

## 5. Les risques, et ce qu'il faut décider avant

- **Hébergement (tranché : espace actuel, Early Stage).** Le programme exclut l'hébergement régional ; les données de support sont donc chez Intercom hors de l'UE, sous le Data Privacy Framework. À écrire dans la page Confidentialité (texte de Julien), et raison de plus pour qu'aucun contenu d'agent n'y passe. Pour mémoire : l'hébergement UE n'existe que pour un espace neuf, sur contrat, offres Advanced ou Expert, hors Early Stage ; aucune migration d'un espace existant, ni de ses conversations (fiche 13 § 1). Même en UE, le nom, l'e-mail et la carte de l'abonné à Intercom et les données des membres de l'équipe partent aux États-Unis pour la facturation et le support. Aux États-Unis, les transferts reposent sur le Swiss-U.S. et l'EU-U.S. Data Privacy Framework. La région de l'espace actuel n'a pas pu être lue (aucun champ du connecteur ne la donne) : l'adresse de connexion la dit (`app.eu.intercom.com` pour l'UE). L'espace actuel ne contient que des essais et des brouillons : en ouvrir un neuf ne perd rien d'utile.
- **Identité par e-mail.** Un e-mail à support@megga.ai ne prouve rien. Pas de donnée de compte sans `Customer authentication` (code à 6 chiffres envoyé à l'adresse connue d'Intercom, 10 minutes, 3 essais) ou JWT. L'adresse de l'expéditeur doit être celle du compte MEGGA pour que la porte retrouve le titulaire. Aucun geste (remboursement, coupure, changement d'adresse) sur la seule foi d'un e-mail : la preuve d'identité de l'app reste la règle.
- **Confidentialité du contenu de l'agent.** Rien de ce que l'agent lit, écrit ou retient ne passe par Intercom : ni attribut, ni connecteur, ni note, ni contexte d'escalade. Les attributs sont des états et des nombres. Les titulaires qui collent eux-mêmes un extrait dans une conversation le font chez Intercom : un article et la notice de confidentialité du Messenger le disent (texte de Julien). Fin Memory garde des faits 180 jours (fiche 03 § 2). Les règles de masquage (carte, plus 10 motifs) s'appliquent avant Fin. La page Confidentialité de MEGGA nomme déjà Intercom ; ce qui change (Messenger, Fin, durée de conservation) est à y ajouter par Julien.
- **Conservation.** Sans calendrier de suppression demandé à Intercom, les conversations restent tant que l'espace existe ; les pièces jointes sont gardées sans limite par défaut (fiche 13 § 3 et § 9).
- **Sortie d'Intercom.** Coût faible si l'on garde la règle « Intercom lit, la porte décide » : on débranche une route de lecture, un JWT et un script. Ce qui se perd : l'historique des conversations (export JSON sans import ailleurs) et les réglages (Workflows, Procedures) qu'il faut refaire.
- **Paiement d'Intercom.** Facturé en dollars, carte de crédit seulement ; après 4 refus en 28 jours, tout s'arrête et les Workflows restent en pause à la reprise (fiche 01 § 6).
- **Messenger mal signé.** Un JWT invalide empêche le Messenger de charger ; un JWT expiré sur le web est ignoré sans erreur et le titulaire redevient visiteur (fiche 13 § 7). L'enforcement est irréversible : à imposer seulement après les essais.

---

## 6. Le plan, dans l'ordre

Chaque étape s'essaie sur nos propres adresses (audience limitée à elles) avant de s'ouvrir aux titulaires.

1. **L'espace.** L'espace actuel, au programme Early Stage (décision du 02.12.2026). Puis : double authentification imposée, mot de passe seul coupé, deux associés avec tous les droits, contact de sécurité renseigné, Fin Memory gardée (décision 4), masquage des numéros de carte, types de pièces jointes restreints, calendrier de suppression à 24 mois demandé (décision 5), `Security > Health Check` au vert. Essai : se connecter, lire le Health Check.
2. **L'e-mail.** Domaine megga.ai authentifié chez Intercom, réponses depuis support@megga.ai, Workflows d'étiquetage, de spam et d'assignation, type de ticket « Facture et paiement » et Back-office « Remboursement ». Essai : écrire depuis nos boîtes, vérifier fil, étiquette, assignation et DMARC.
3. **Le Help Center.** Julien reprend les 32 brouillons (dont l'article qui cite l'offre Free), publication sur un sous-domaine de megga.ai, en français d'abord. Essai : `Preview` de Fin sur les questions réelles déjà reçues.
4. **Fin sur l'e-mail.** Règles d'escalade (remboursement, impayé, suppression, plainte, sécurité), limite stricte de résultats, audience limitée à nos adresses, puis à tous. Essai : une dizaine d'e-mails réalistes, dont des ambigus, et lecture des événements de conversation.
5. **Le lien vers la console.** Attribut `support` (MG-…) et Quick Link de l'Inbox vers la fiche ; la console accepte `?support=`. Essai : ouvrir la fiche d'un compte d'essai depuis l'Inbox, vérifier la ligne du journal.
6. **Le Messenger dans app.megga.ai.** Route du JWT dans la porte, Messenger dans l'app avec `shutdown`, attributs verrouillés, notice de confidentialité ; d'abord sur les comptes d'essai, enforcement du JWT seulement après. Essai : deux comptes sur un même navigateur, l'historique de l'un jamais visible de l'autre.
7. **Fin lit l'état du compte.** Route de lecture de la porte avec sa clé, connecteur en lecture seule, `Customer authentication` allumé, Condition après chaque appel, Guidance « ne jamais inventer un chiffre de compte ». Essai : comptes de test (essai, actif, impayé, pause, crédits épuisés), journal du connecteur.
8. **L'effacement.** La porte efface le contact Intercom à l'effacement d'un compte. Essai : effacer un compte de test et vérifier que le contact et ses conversations ont disparu.
9. **Plus tard, si le volume le justifie.** Pro et Operator (100 $ par mois) pour tenir le Help Center ; `Ask for input` pour les demandes de remboursement (Fin pose la question, l'associé décide et rembourse dans la console).

---

## 7. Les décisions de Julien (02.12.2026)

1. **Hébergement** : l'espace actuel, au programme Early Stage, sans hébergement UE.
2. **Premier canal** : l'e-mail d'abord (étapes 1 à 5), puis le Messenger dans l'app (étape 6).
3. **Remboursements** : Fin recueille seulement la demande (ticket Back-office) ; un associé rembourse toujours dans la console.
4. **Fin Memory** : gardée (180 jours). À écrire dans la page Confidentialité par Julien : ce qu'elle retient, combien de temps, comment la couper pour un titulaire qui le demande. Elle ne doit jamais retenir de contenu d'agent.
5. **Conservation** : 24 mois. Demander à Intercom un calendrier de suppression à 24 mois et l'écrire dans la page Confidentialité.

---

**Ce qui n'a pas pu être vérifié** : la région de l'espace actuel (l'offre est Early Stage, dit Julien) ; le prix d'un contrat UE ; le prix annuel exact des sièges (la page des prix ne dit pas clairement si 29, 85 et 132 $ sont annuels, l'article des sièges ne donne que le mensuel) ; le tarif de la Fin Agent API (« en cours de finalisation ») ; la purge effective des pièces jointes à la suppression d'un contact. **À corriger dans les fiches** : fiche 01 § 4 (prix de Pro : 100 $ par mois, 500 conversations analysées, 6 000 crédits) et fiche 01 § 2 (ajouter les prix annuels de la page des prix).
