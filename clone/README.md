# Le moteur du clone : le prototype

Le prototype demandé par Thomas (21.11.2026) pour vérifier l'architecture de [docs/clone-agent/13-architecture-mondiale.md](../docs/clone-agent/13-architecture-mondiale.md) avant d'engager le lot C1 : **une instance par titulaire** (Durable Object), **un moteur en TypeScript**, **une passerelle des modèles** qui seule détient les clés et ne laisse rien sortir en clair, et tout le cycle de vie d'un titulaire, de l'inscription à l'effacement. Rien n'est déployé sans « Fusionne et déploie » de Julien.

## Ce qu'il y a ici

| Fichier | Rôle |
|---|---|
| `src/index.ts` | la porte : inscription, sessions, routage vers l'instance, Stripe, relevé, effacement |
| `src/porte/` | sessions signées, zones par pays, adresse des instances (HMAC), débit compté par Cloudflare avant tout réveil (`debit.ts`) |
| `src/titulaire/instance.ts` | l'instance du titulaire : ce que la porte appelle ; le reste est rangé à côté (`magasin.ts` : base, clé, réglages ; `moteur.ts` : la boucle de l'agent ; `faire.ts` : les actions ; `lectures.ts` ; `echeances.ts`) |
| `src/titulaire/extraction.ts` | l'extraction d'un lot de mails (lot C3.2) : la classe A, B ou C de chaque mail, puis les faits, personnes, styles par contexte, exemples tels quels et décisions, contrôlés avant écriture, chacun avec son mail et sa certitude ; un fait qui contredit le titulaire devient une question |
| `src/titulaire/consolidation.ts` | la consolidation de nuit, sans modèle : doublons fondus, certitudes recalculées, cinq exemples par contexte, trois questions au plus pour le point du jour |
| `src/titulaire/sens.ts` | la recherche par le sens (lot C3.3) : les vecteurs bge-m3 des exemples, décisions et faits confirmés, calculés par la passerelle, gardés chiffrés (un octet par dimension), cherchés exactement parmi ceux du titulaire |
| `src/titulaire/premier.ts` | le premier service (lot C3.4) : les reçus qui attendent, trois brouillons, garder ou écarter ; ce que l'ingestion a appris |
| `src/titulaire/jeu.ts` | le jeu « Qui a écrit ça ? » (lot C3.5) |
| `src/titulaire/apprentissage.ts`, `banque.ts` | le learning score et ses deux voies : les questions (banque qui se renouvelle) et le mode Learning (comptes en direct, signaux de l'écran) ; calcul pur dans `commun/apprentissage.ts` |
| `src/titulaire/autonomie.ts` | le curseur d'autonomie et la décision avant chaque action |
| `src/titulaire/coherence.ts` | le contrôle de cohérence (lot C4.3) : un appel séparé, sur les modèles maison, juge une action qui partirait seule ; il voit l'action, la demande du titulaire ou sa mission, ses règles, l'heure chez lui et le volume, jamais un contenu lu ; un doute, une panne ou trop d'actions dans l'heure la font attendre l'accord, jamais en lot |
| `src/titulaire/apprendre.ts` | l'apprentissage (lot C5) : chaque « oui », retouche ou « non » devient une leçon ; la nuit, une décision (une contradiction devient une question), une préférence d'écriture tirée de deux retouches au moins sur les modèles maison, proposée au titulaire avant de s'appliquer, une proposition d'autonomie après 40 « oui » sans retouche ; un oubli efface ce qui en a été déduit ; la ressemblance par semaine dans le relevé |
| `src/titulaire/bornes.ts` | les sorties bornées (lot C4.3) : un envoi ou un appel d'outil tiers qui porterait un lien que le titulaire n'a jamais donné (ni dans sa demande, ni dans son portrait, ni sur son domaine) attend son accord, jamais en lot |
| `src/titulaire/regles.ts` | les règles dures dites en mots (lot C4.3) : traduites en termes, montrées, confirmées par le titulaire |
| `src/titulaire/chiffrement.ts` | la clé de données du titulaire, enveloppée par la clé de zone ; AES-GCM avec données associées |
| `src/titulaire/identite.ts` | les consignes : identité unique, injection, agent d'accueil, extraction ; le dossier du tour (personnes concernées, exemples et décisions proches, dans un budget), après les consignes stables gardées en cache |
| `src/titulaire/schema.ts` | la base d'une instance : le modèle de soi et le travail du clone |
| `relais/` | le relais des connecteurs (lots C2.2 et C3.1), un Worker sans adresse publique : la seule sortie vers les services des titulaires ; il détient seul le client OAuth de MEGGA chez Google, échange les codes, renouvelle les jetons, lit Gmail et l'agenda par lots et retire les autorisations, sans rien garder |
| `src/titulaire/comptes.ts` | les comptes branchés : l'autorisation Google d'un titulaire, chiffrée dans son instance, service par service |
| `passerelle/` | la passerelle des modèles, un Worker sans adresse publique : classement, sas de pseudonymisation (avec le détecteur d'entités maison, `detecteur.ts`, lot C3.3 : il échoue fermé), vecteurs bge-m3, route maison ou extérieure, contrôle de sortie, aucune technique nommée dans les réponses (`identite.ts`), coût de chaque appel et plafond du jour par fournisseur (`tresorerie.ts`) |
| `commun/` | le contrat entre l'instance et la passerelle, les offres et les crédits ; la configuration commune avec le noyau Python (`config.ts`, `config.schema.json` exporté par `python -m noyau.config_clone`, les cas de parité `config.cas.json`) |
| `migrations/` | l'annuaire (D1) : identifiant opaque, pays, zone, offre ; ni nom ni courriel |
| `e2e/` | le clone en local pour le parcours de bout en bout de la console et les entretiens simulés (lot C2.5) : `demarrer.sh` lance la porte, la passerelle et le relais avec un faux fournisseur (Claude, modèles maison, Google, courriel), ou la vraie passerelle avec `reel` ([docs/clone-agent/16](../docs/clone-agent/16-essais-c2.md)) |
| `entretiens/` | les dix entretiens simulés de l'accueil, notés sur le portrait (`--faux` : la mécanique seulement) |
| `test/` | les essais, dans le vrai moteur des Workers, avec un faux fournisseur de modèles |

## Le cycle de vie couvert

| Étape | Route | Ce qui se passe |
|---|---|---|
| Naissance | `POST /interne/titulaires` (la console seule, `CLE_CONSOLE`) ; `POST /inscription` en essai seulement | deux accords exigés ; zone d'après le pays (Europe ouverte ; Suisse en Europe avec son accord ; le reste refusé en 403, pas de liste d'attente) ; valve du gratuit (au-delà des places du mois, refus 403) ; l'instance naît avec sa clé ; rejouée, elle retrouve le même titulaire |
| Sessions | `POST /interne/session`, `POST /interne/revoquer` (la console seule) | une session de 15 minutes, renouvelée par la console ; révoquer rend caduques toutes celles déjà données |
| Onboarding | `POST /accueil`, `POST /accueil/agui`, `GET /accueil` | l'agent d'accueil (lot C2.1) ouvre la conversation sans modèle, note faits, personnes, corvées et règles, propose les missions tirées des corvées, le bouton de branchement d'un compte, le portrait et le curseur d'autonomie, en cartes gardées avec sa réponse ; un seul fil avec la conversation du clone ; aucun crédit ; un message qui contient un mot de passe ou un code suivi de sa valeur, une clé ou un numéro de carte est remplacé avant tout (`src/titulaire/secrets.ts`), à l'accueil comme dans la conversation, où le clone répond alors sans modèle et sans crédit ; `GET /accueil` dit où il en est, pour la reprise ; `POST /accueil/agui` rend le même tour en flux AG-UI pour CopilotKit (lot C2.3) : chaque carte part dès qu'elle est posée, comme un appel d'outil `carte_…`, puis la réponse d'un bloc et l'état |
| Onboarding de la console | `POST /accueil/reponses`, `POST /accueil/reprendre`, `POST /accueil/terminer`, `GET /profil`, `PUT /profil/avatar`, `GET /profil/avatar` | l'onboarding en six questions de la console (lot 6 de l'audit, `src/titulaire/onboarding.ts`) : les réponses arrivent en une fois, relues champ par champ (un secret, ou une valeur hors de la liste, refusé en nommant son champ) ; le clone choisi (une des huit mascottes, ou un avatar et son prénom) est gardé tout de suite et devient le nom sous lequel le clone se présente ; l'ancien accueil ne s'ouvre plus et ne répond plus dès qu'une construction existe ; la construction suit, sans modèle ni crédit : le travail dans le portrait, l'exemple de message et la façon d'écrire dans le style, les limites dans l'autonomie (envoyer, accepter un rendez-vous : jamais moins prudent qu'au départ) ou en règles écrites, nées consignes (« jamais seul » : avec son accord, jamais un refus), les outils souhaités (le clone les connaît ; seul leur nombre est compté, jamais leurs noms), une mission proposée par corvée, que le clone connaît une fois acceptée ; `GET /accueil` en dit les étapes et les missions (« avec votre accord » pour ce que son autonomie réelle fait proposer : envoyer, au départ, et engager toujours) ; le métier et les outils ne se redemandent pas en séance avant leur rappel ; un exemple sensible n'est pas gardé ; des réponses perdues avant toute écriture effacent la construction, et la console les renvoie ; chaque étape s'écrit d'un bloc avec sa marque « fait », une étape en échec (ou restée en cours après une relance) reprend avec `POST /accueil/reprendre` sans rien écrire deux fois ; `POST /accueil/terminer` (« Entrer ») accepte les missions encore là et ouvre le logiciel ; jamais deux fois ; l'avatar (PNG, JPEG ou WebP reconnus à leur signature, 400 Ko au plus, envoyé avant les réponses ; il s'efface quand une mascotte le remplace) est gardé chiffré et rendu au seul titulaire, sans être interprété (`nosniff`, `sandbox`) |
| Portrait | `GET /portrait`, `POST /portrait/corriger` | ce que le clone sait, avec la source et la certitude ; le titulaire corrige ou oublie, d'un geste ou en le disant à l'agent d'accueil ; il accepte ou refuse une mission |
| Branchement | `POST /comptes/lien`, `POST /comptes/retour`, `DELETE /comptes/google` ; `POST /comptes` (démo) | Gmail et l'agenda Google, branchés par le titulaire lui-même (lot C2.2) : le lien de consentement (lecture seule, PKCE, un état à usage unique de 10 minutes gardé dans l'instance), le retour remis par la console et échangé par le relais, les jetons chiffrés ; un accès décoché ou un autre compte Google est refusé et retiré chez Google ; débrancher et tout effacer retirent l'autorisation. Le connecteur `demo` (boîte mail et agenda d'exemple) reste, avec son ingestion sur les modèles maison |
| Sources | `GET /sources`, `PUT /sources`, `POST /sources/arreter` | ce que le clone lit chez Google, choisi par le titulaire (lot C3.1) : les mails envoyés (12 mois, 2 000 au plus), les reçus (3 mois, après les envoyés), l'agenda (6 mois et l'année qui vient), chaque période réglable et figée au choix ; le relais lit par lots, l'instance garde chiffré, extrait sur les modèles maison sans ce que le titulaire cite, puis efface le corps des mails (seuls restent ce qui en est tiré et l'identifiant chez Gmail ; rien n'entre dans la boîte du clone) ; reprise au même point après une panne, jeton renouvelé, compte à rebrancher, plafond d'ingestion de 0,50 $ par titulaire (les corps en attente s'effacent) ; arrêter, ou arrêter et effacer tout ce qui vient d'une source, sauf ce que le titulaire a dit |
| Questions | `GET /questions`, `POST /questions/repondre` | ce que le clone demande au titulaire (lot C3.2) : une personne lue dans plusieurs mails, un fait lu qui contredit ce qu'il a dit ; trois au plus, posées une fois dans le point du jour ; oui confirme, non oublie |
| Premier service | `POST /brouillons`, `GET /brouillons`, `POST /brouillons/:id`, `GET /ingestion` | trois brouillons de réponse aux mails reçus qui attendent (lot C3.4), préparés dans l'app et jamais envoyés ni écrits chez Google ; sans ingestion des reçus, les reçus récents sont lus en mémoire, sans rien garder ni apprendre ni créer de source ; neuf brouillons offerts, puis une tâche chacun ; garder (une vraie correction, sans adresse : un exemple du titulaire) ou écarter ; la progression de l'ingestion en nombres |
| Jeu | `GET /jeu`, `POST /jeu`, `POST /jeu/tour`, `POST /jeu/repondre` | « Qui a écrit ça ? » (lot C3.5) : cinq tours, deux réponses à un vrai mail reçu (la sienne, relue chez Gmail, et celle du clone) ; reconnue, sa réponse devient un exemple ; ce qui cloche, dit par lui, une préférence d'écriture ; les textes d'un tour s'effacent dès la réponse ; trois parties par jour, offertes |
| Learning score | `GET /apprentissage`, `PUT /apprentissage`, `GET /apprentissage/questions`, `POST /apprentissage/questions`, `POST /apprentissage/observations`, `POST /apprentissage/ecran/oublier` | deux voies font monter le score du clone ([docs/clone-agent/20](../docs/clone-agent/20-learning.md)) : répondre à des questions, à tout moment, d'une banque qui se renouvelle (`src/titulaire/banque.ts` : le moment chaque semaine et chaque mois, les lacunes du modèle de soi, la banque fixe, les rappels après six mois, des mises en situation composées ; sans modèle ni crédit ; 15 réponses par jour au plus) ; ou allumer le mode Learning, qui laisse le clone observer : ses comptes relus toutes les heures (les envoyés et l'agenda, jamais les reçus), et les signaux de l'écran avec accord exprès (application, moment, minutes : jamais de contenu ; une habitude vue trois jours devient un fait) ; le score part de 1 %, monte avec ce qui est appris et les jours d'apprentissage, approche 99 % sans l'atteindre, et s'érode lentement sans apprentissage (`commun/apprentissage.ts`, étude : `outils/etude-apprentissage.mjs`) |
| Demandes | `POST /messages` | le clone travaille avec ses outils (mails, agenda, mémoire) ; 1 crédit par tâche |
| Autonomie | `PUT /autonomie`, `PUT /autonomie/domaine`, `POST /regles`, `POST /regles/:id` | observer, proposer, agir, par domaine et par genre, ou d'un curseur par domaine (engager reste toujours à valider) ; règles dures. Une règle dite en mots (lot C4.3, `src/titulaire/regles.ts`) est traduite sur les modèles maison en termes à surveiller, montrée dans le portrait (`traduction`) ; tant que le titulaire ne l'a pas confirmée, une action qu'elle toucherait attend son accord ; `POST /regles/:id` l'accepte (telle quelle ou avec ses termes) ou la garde en simple consigne |
| À valider | `GET /a-valider`, `POST /a-valider/:id` | oui, non, modifier ; une retouche est mesurée et devient un exemple de style |
| Mail reçu | `POST /demo/mail-entrant` (essai seulement) | tri par un modèle maison ; une demande venue d'un mail n'est jamais exécutée seule |
| Veille de la boîte | `POST /entrant/gmail`, `POST /entrant/microsoft` (publiques, anonymes) | lot 7 (`src/titulaire/veille.ts`, `src/porte/entrant.ts`) : la vraie boîte lue seule, Gmail par le push de Pub/Sub (jeton OIDC vérifié par le relais), Outlook par un abonnement de Graph sans contenu (validationToken, clientState tiré au hasard et gardé chiffré, cycle de vie) ; le signal ne fait que rapprocher la lecture, qui part toujours du curseur chiffré ; sans push configuré, toutes les 15 minutes ; au premier branchement, le curseur est posé et rien n'est trié ; 20 mails triés au plus par passage, quota `mailsTries`, envoyés, mails du titulaire et du clone écartés, en-têtes seuls gardés ; l'annuaire ne garde qu'une empreinte de l'adresse Gmail ou de l'abonnement (`veilles`) ; même réponse que l'adresse soit connue ou non, corps borné, débit par adresse ; le point du jour compte les non-lus de la vraie boîte, et omet la phrase si elle est illisible |
| Pause, confidentialité | `POST /pause`, `POST /confidentialite` | tout en « observer » ; niveau strict : rien ne sort, même pseudonymisé |
| Journal, notifications | `GET /journal`, `GET /notifications` | ce que le clone a fait ; le point du jour, composé sans modèle |
| Facturation | `POST /stripe` | événements signés (5 minutes) : offre, recharge, résiliation ; au premier abonnement payé d'un filleul, la récompense du parrainage (503 si un don échoue : Stripe relivre) |
| Parrainage | `GET /parrainage`, `POST /parrainage/code` ; `parrain` à la naissance ; `GET /interne/admin/parrainages`, `POST /interne/admin/parrainages/code`, `POST /interne/admin/parrainages/refuser` (clé d'administration) | docs/parrainage.md : un code de 8 caractères créé à la première demande ; le filleul rattaché à sa naissance (un code mauvais est ignoré, jamais un refus) ; 100 crédits chacun au premier abonnement payé du filleul, jamais à une recharge ni à un essai gratuit ; 10 parrainages récompensés par an et par parrain ; même client Stripe que le parrain : refusé ; les crédits offerts ne périment pas ; notification et courriel par l'instance (liaison `COURRIEL`) ; l'annuaire ne garde que des identifiants opaques |
| Relevé | `GET /interne/releves` | pour MEGGA : des nombres, jamais de contenu |
| Console de MEGGA | `GET /interne/admin/totaux`, `GET /interne/admin/titulaire?id=`, `POST /interne/admin/couper`, `/relancer` (clé d'administration) | des totaux (zone, pays, offre, inscrits et actifs du jour et des 7 jours) et la fiche d'un titulaire par son identifiant opaque, en nombres seulement ; couper arrête tout appel de modèle et toute action (même validée), sans que le titulaire puisse le relancer, et le prévient ; la relance lui rend sa pause d'avant ; un pays ou une zone de moins de 5 titulaires se fond dans « autres », affiché seulement à partir de 5 ; les places gratuites restantes du mois |
| Conversation | `POST /messages`, `GET /conversation` (`?avant=` pour remonter) | chaque demande et chaque réponse gardées chiffrées (2 000 messages au plus) ; les 12 derniers redonnés au clone avant la demande, balisés comme contexte, jamais dans ses consignes, et seulement ceux d'une tâche partie vers l'extérieur (jamais de classe A) |
| Export | `GET /export` | tout, lisible |
| Effacement | `DELETE /compte`, ou `POST /interne/effacer` (la console, avec le compte) | l'instance vidée (clé comprise), l'annuaire aussi ; son code de parrainage et ses parrainages comme filleul disparaissent, ceux où il était parrain perdent son identifiant |

## Ce que les essais prouvent

`npm test` : 185 essais (et 7 pour `secrets.sh`, sous Node), dont le cycle complet en 20 étapes, les 46 essais de parité de la configuration et les vingt questions sur le modèle (`test/identite.test.ts`). À chaque étape, le faux fournisseur note tout ce qui sortirait de la zone, et l'essai vérifie :

- **aucun nom, prénom, courriel ni IBAN en clair vers Claude** : seulement des jetons (`[PERSONNE_1]`, `[TITULAIRE]`…), ré-identifiés au retour ;
- **une donnée sensible (un IBAN) reste sur les modèles maison**, et le niveau strict n'envoie rien dehors ;
- **la porte et les instances n'appellent jamais l'extérieur** : seule la passerelle le peut, et seule elle a les clés ;
- **un mail piégé ne fait rien partir**, même quand le titulaire a mis les mails en « agir » ;
- **le fil envoyé à Claude ne change jamais** d'un tour à l'autre (réflexion préservée) ;
- **tout est chiffré au repos** dans l'instance, et une valeur chiffrée ne se déchiffre pas chez un autre titulaire ;
- **l'isolation** entre titulaires, **l'effacement** complet, **le relevé** sans contenu, **les signatures** de Stripe et des sessions.
- **la revue de sécurité de C1.7b** (`test/securite.test.ts`) : un mail piégé n'écrit rien dans la mémoire ; un destinataire illisible ne passe jamais pour connu ; une règle dure tient malgré les invisibles, les sosies et les retours à la ligne ; un événement de Stripe relivré ne compte qu'une fois ; chaque connexion est notée et visible du titulaire ; la clé de zone change sans perdre une donnée.

L'essai de charge, hors de la CI : `CHARGE_N=10000 npm run charge` fait naître N titulaires, endort toutes les instances, réveille chacune par sa session, puis fait travailler un échantillon. Il vérifie qu'aucune ne répond pour une autre.

Les essais ont trouvé, et fait corriger, deux vraies fuites pendant le développement : un prénom collé à un `\n` dans un résultat JSON échappait au sas, et une adresse citée dans un mail piégé passait pour « nommée par le titulaire ».

## Lancer

```bash
cd clone && npm ci && npm test
```

```bash
cd clone && npm run typecheck
```

En local, avec les deux Workers (il faut d'abord poser les secrets dans `.dev.vars` et `passerelle/.dev.vars`, voir les commentaires des `wrangler.jsonc`) :

```bash
cd clone && npm run dev
```

## Déployer

Rien n'est déployé sans « Fusionne et déploie » de Julien. La marche à suivre, une seule fois puis à chaque version : [docs/clone-agent/15-deploiement.md](../docs/clone-agent/15-deploiement.md) (l'annuaire en UE, les débits, le workflow « déployer le clone », `secrets.sh`, la vérification en ligne).

## Les choix

- **Pas de SDK d'agents** : la boucle de l'agent est la nôtre (une centaine de lignes dans `instance.ts`), parce qu'entre deux tours la passerelle pseudonymise et ré-identifie, et que chaque action passe par la décision d'autonomie. Les Managed Agents d'Anthropic, qui hébergent la boucle chez eux, ne sont pas retenus pour la même raison : les données en clair ne doivent pas sortir de la zone.
- **Claude par le SDK officiel** (`@anthropic-ai/sdk`), modèle `claude-sonnet-5-5` (`claude-opus-5-5` pour une tâche difficile), effort `medium`, cache du système. **Les secours côté serveur sont activés** (`fallbacks: "default"`) : si le modèle refuse pour une raison de sécurité, l'API rejoue la requête sur un modèle de secours ; on peut les retirer dans `passerelle/src/exterieur.ts`.
- **Les modèles maison** parlent le format de discussion « compatible OpenAI » : Workers AI de Cloudflare au départ (gpt-oss, décision de Julien du 22.11.2026), par la liaison `AI` de la passerelle, sans jeton (vérifiée par un vrai appel le 22.11.2026 : réponse, appels d'outils et usage au format attendu) ; ou tout hébergeur qui l'expose, par `MAISON_URL`, sans changer d'adaptateur. Attention : avec la liaison, `npm run dev` appelle le vrai Workers AI du compte (connexion à wrangler, facturé).
- **Les juridictions** : en production, chaque instance est créée dans la juridiction de sa zone. Le moteur local ne les connaît pas : en mode `essai` seulement, la porte s'en passe (`src/porte/instances.ts`).

## Ce qui reste avant C1

- **La connexion** : clés d'accès (passkeys) et double authentification ; le prototype ne délivre une session qu'à l'inscription (`POST /connexion` répond 404).
- **Les vrais connecteurs** : Gmail (notifications push), Google Agenda, Outlook, à la place du connecteur `demo` ; la validation de Google.
- **L'ingestion par Workflows** pour les grosses boîtes (le prototype passe par les alarmes de l'instance, par lots de 20).
- **Le détecteur d'entités** des modèles maison, en plus des règles du sas (noms sans majuscule, surnoms).
- **La recherche par le sens** dans le modèle de soi (vecteurs) ; le prototype choisit les exemples les plus récents.
- **La console** : les écrans de l'onboarding, du portrait et de « À valider » restent à brancher sur ces routes.
- **Le coût de l'extraction** : chaque lot déchiffre les personnes, faits et décisions déjà notés pour les comparer ; à mesurer sur une boîte de 2 000 envoyés et 2 000 reçus, et garder cet index en mémoire entre deux lots si c'est lent.
- **La taille des lots d'ingestion** : un lot de 20 mails dont l'extraction dépasse 8 000 jetons échoue, puis est passé après trois essais ; à mesurer sur de vraies boîtes, et découper le lot plutôt que le passer si c'est fréquent.
- **L'alerte de la trésorerie** (la dépense du jour au-dessus de la recette du jour, docs/clone-agent/13) : avec la console des clones (C1.6).
- **Les mesures réelles** : limites et prix vérifiés ([14](../docs/clone-agent/14-verifications-c1.md)) ; le coût par tâche se compte maintenant (relevé `cout_micro`), reste à le mesurer sur de vrais titulaires et à recaler les plafonds.
