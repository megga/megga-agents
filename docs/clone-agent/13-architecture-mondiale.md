# 13. L'architecture mondiale, payée à l'usage

Exigences de Thomas (21.11.2026) :

1. **Un déploiement mondial**, et une feuille de route de croissance organique : grandir au rythme de la clientèle.
2. **Aucune avance de trésorerie** sur des serveurs : chaque nouveau client fait naître, instantanément, sa propre instance.
3. **Une sécurité irréprochable** : MEGGA est une société de cybersécurité, la protection des données de ses clients est sa vitrine.

Ce fichier décrit l'architecture qui répond aux trois. Elle **remplace, pour le clone, les pools partagés et les cellules Postgres de [09-infrastructure.md](09-infrastructure.md)**, qui supposaient des conteneurs gardés éveillés et des cartes graphiques louées au mois : des frais avancés. Elle reprend l'option C de [02-architecture.md](02-architecture.md), qu'on gardait pour plus tard, et en fait le socle. Les agents d'entreprise actuels ne changent pas.

## L'idée en une phrase

**Chaque titulaire a sa propre instance, un objet Cloudflare qui naît en quelques millisecondes à son inscription, garde ses données dans sa propre base, dort quand il ne sert pas, et ne coûte que ce qu'il consomme ; tout le reste (modèles, navigateur, tâches longues, fichiers) est payé à l'usage, et les clients paient avant que nous payions.**

## Les principes

1. **Le coût d'un client naît avec lui et meurt avec lui.** Aucun serveur loué au mois, aucune carte graphique réservée, aucune base à provisionner. Les seuls frais fixes de départ se comptent en dizaines de dollars par mois.
2. **Une instance par client, isolée par construction.** Pas une ligne dans une base commune protégée par des règles : un objet à part, avec son propre stockage et sa propre clé. Une erreur de code ne peut pas mélanger deux clients, parce qu'ils ne partagent rien.
3. **Mondial dès l'architecture, ouvert pays par pays.** Le même code sert partout ; un pays s'ouvre quand le droit est vérifié et que les clients le justifient.
4. **Chaque dépense fixe a un déclencheur.** On ne s'engage sur un coût récurrent (cartes graphiques, zone Suisse, certification) que quand la marge des clients déjà là le couvre.
5. **La sécurité ne se négocie pas avec la trésorerie.** Ce qui protège les données est dans le premier lot, pas « quand on aura les moyens ».
6. **On peut partir.** Le code tourne aussi sur workerd, le moteur libre des Workers ; chaque titulaire s'exporte en entier. La dépendance à Cloudflare est un choix, pas un piège.

## Vue d'ensemble

```mermaid
flowchart TB
  U[Titulaire : app web, mobile, WhatsApp] --> P

  subgraph CF[Réseau Cloudflare, plus de 300 villes]
    P[Porte<br/>Worker, au plus près du titulaire]
    A[(Annuaire D1<br/>identifiant opaque, pays, zone)]
    subgraph J[Juridiction du titulaire : UE, États-Unis, ou région du monde]
      T[Instance du titulaire<br/>Durable Object : son moteur, sa base SQLite,<br/>sa clé, ses alarmes, sa connexion en direct]
      W[Tâches longues<br/>Workflows : ingestion, consolidation]
      B[Navigateur à la demande<br/>Browser Rendering]
      F[(Fichiers chiffrés<br/>R2 en juridiction)]
    end
    G[Passerelle des modèles<br/>Worker : seule détentrice des clés des fournisseurs]
  end

  P --> A
  P --> T
  T --> W
  T --> B
  T --> F
  T --> G
  W --> G
  G -->|données brutes| OM[Modèles ouverts à la demande<br/>Workers AI, payés au jeton]
  G -->|texte pseudonymisé seulement| EX[Modèle extérieur<br/>Claude, API de la plateforme]
  T --> CO[Connecteurs directs<br/>Gmail, Agenda, Outlook]
```

## L'instance du titulaire

Un **Durable Object** par titulaire : un petit serveur à lui, adressé par son identifiant, placé dans sa juridiction, qui ne vit que quand il sert.

| | |
|---|---|
| **Naissance** | à l'inscription, à la première requête : quelques millisecondes, sans rien provisionner. C'est « une instance serveur par nouveau client, instantanément ». |
| **Ce qu'elle contient** | le moteur du clone (la boucle de l'agent), sa base SQLite (tout le modèle de soi de 04, le journal, la file de ses tâches, les jetons de ses connecteurs), sa clé de données, ses alarmes (point du jour, missions, rappels), sa connexion en direct avec l'app |
| **Sommeil** | sans activité, elle s'endort (hibernation) : plus de calcul facturé, seulement le stockage. Une alarme ou un message la réveille en quelques millisecondes, pas en deux minutes comme un conteneur |
| **Coût** | environ **0,08 $ par mois** pour un titulaire actif (50 Mo de données, environ 17 minutes d'activité par jour en comptant l'attente des modèles), **0,01 $** pour un titulaire endormi. Ordres de grandeur sur les prix publics de Cloudflare, à revérifier |
| **Capacité** | une base de plusieurs gigaoctets par instance (limite à revérifier) : des années de modèle de soi |
| **Recherche par le sens** | les vecteurs du titulaire (quelques milliers) sont dans sa base ; la recherche exacte, en mémoire, prend quelques millisecondes. Pas de service de vecteurs commun |
| **Effacement** | l'instance, sa base, ses fichiers et sa clé sont détruits ; les copies de récupération de Cloudflare (environ 30 jours) expirent ensuite. La politique de confidentialité annonce un effacement complet sous 30 jours |

**Pourquoi c'est plus sûr que les cellules de 09** : il n'existe aucune requête qui puisse lire deux titulaires, parce qu'aucune base ne contient deux titulaires. La sécurité par ligne, le jeton signé qui choisit le titulaire et la crainte d'un bug de filtre disparaissent : l'isolation est physique, pas logique.

**L'adresse d'une instance** est dérivée de l'identité vérifiée par la porte (un HMAC avec une clé de MEGGA) : on ne peut ni la deviner, ni en demander une autre.

## Le moteur du clone en TypeScript

Le noyau actuel est en Python (Agno) et tourne dans des conteneurs. Une instance à la milliseconde qui dort pour rien demande que le moteur tourne **dans** le Durable Object, donc en JavaScript ou TypeScript. **Recommandation : écrire le moteur du clone en TypeScript**, sur le cadre d'agents de Cloudflare (Agents SDK, construit sur les Durable Objects) ou sur notre propre boucle.

| Pour | Contre |
|---|---|
| l'instance par client, instantanée et à coût nul au repos, n'est possible que comme ça | deux moteurs à tenir : Python pour les agents d'entreprise, TypeScript pour le clone |
| le clone est neuf : `packs/clone/` n'existe pas encore, il n'y a rien à réécrire | des briques du noyau à refaire (mémoire, rappels, garde-fous) |
| la porte est déjà en JavaScript, avec le WhatsApp de Meta (`porte/src/meta.js`) | |
| le dépôt a déjà l'habitude de la parité entre deux moteurs (`parite/`, la bascule d'Alix FSP) | |

**Ce qui reste commun** : le format de configuration (le schéma de `noyau/config.py` exporté en JSON Schema et vérifié des deux côtés), les consignes, les gabarits, l'atelier (versions, essai, mise en service), les tarifs et le relevé chiffré. Les tests de parité vérifient que les deux moteurs lisent la même configuration de la même façon.

**L'alternative** (garder Python) : un petit pool de conteneurs partagés toujours éveillés, soit quelques dizaines de dollars de frais fixes par zone et par mois, et des instances qui ne sont plus « une par client ». Moins fidèle à l'exigence, à garder en repli si le moteur TypeScript bute.

## Tout le reste, payé à l'usage

| Besoin | Service | Facturé | Frais fixes |
|---|---|---|---|
| Entrée, routage, débit | Workers (la porte) | à la requête | 5 $ par mois pour le compte Workers payant |
| Instance du titulaire | Durable Objects, stockage SQLite | à la requête, à la durée active, au Go stocké | aucun |
| Tâches longues (ingestion de 2 000 mails, consolidation de nuit) | Workflows (exécution durable, reprise après panne), sans contenu : voir [14](14-verifications-c1.md) | à l'usage | aucun |
| Annuaire | D1 (déjà là, en juridiction UE) | à l'usage | aucun |
| Fichiers | R2 en juridiction | au Go stocké, sans frais de sortie | aucun |
| Navigateur (C6) | Browser Rendering de Cloudflare, ou un conteneur à la demande | à l'heure de navigateur | aucun |
| Modèles ouverts (données brutes, classe A) | Workers AI | au jeton | aucun |
| Modèle extérieur (texte pseudonymisé) | Claude, par l'API de la plateforme Claude | au jeton | aucun |
| Connecteurs Gmail, Agenda, Outlook | notre code, dans l'instance | rien (les API sont gratuites) | la validation de Google, voir la feuille de route |
| Longue traîne des connecteurs | Composio | à l'appel | forfait gratuit d'abord |
| Paiements | Stripe, avec le calcul des taxes du monde entier | au pourcentage | aucun |
| Courriels | Email Service de Cloudflare (déjà là) | à l'envoi | aucun |

**Les frais fixes d'infrastructure de départ** : de l'ordre de quelques dizaines de dollars par mois (compte Workers, domaine, page d'état). Tout le reste suit le nombre de clients.

### Les modèles maison sans cartes graphiques louées

[12-confidentialite.md](12-confidentialite.md) prévoyait deux cartes graphiques par zone, environ 10 800 $ par mois : une avance que l'on n'a pas. La règle de confidentialité ne change pas ; seul le moyen change, par étapes :

1. **Au départ** : les modèles ouverts sont servis **à la demande, au jeton**, par Workers AI de Cloudflare, déjà notre hébergeur, sans conservation ni entraînement ([14](14-verifications-c1.md)). Ce n'est pas un éditeur de modèles qui lit les données : c'est le même statut que l'hébergeur de la base.
2. **Au seuil** : quand la facture mensuelle de ces modèles dans une zone dépasse le coût de deux cartes dédiées (environ 3 600 $ par mois), on passe à nos propres cartes dans cette zone. C'est alors moins cher, et c'est payé par les clients déjà là.
3. **Plus tard** : l'informatique confidentielle (enclaves sur les cartes graphiques, attestées), pour la zone Suisse et l'offre Ultra.

### Les paliers du modèle extérieur (C4.4)

Ce qui part chez Claude (déjà pseudonymisé, et seulement ce que le sas et le niveau du titulaire laissent sortir) passe par trois paliers, dans la passerelle :

- **Léger (Haiku 5.5)** : tout commence là. Pas de secours côté serveur sur ce modèle : la passerelle s'en charge.
- **Standard (Sonnet 5.5)** : la tâche y monte, et y reste, quand le léger échoue (erreur, refus, réponse vide ou coupée) ou quand il veut appeler un outil qui écrit au nom du titulaire ; sa réponse est alors écartée et le même tour rejoué au standard, sur le même texte. Un brouillon dans le style du titulaire y part d'emblée, jusqu'à ce que le jeu « Qui a écrit ça ? » montre que le léger le tient.
- **Difficile (Opus 5.5)** : seulement quand l'instance le demande, en Pro et en Ultra, à 5 crédits. Ailleurs, la tâche se fait au standard, à 1 crédit.

Monter change de modèle, jamais de route : une tâche stricte, de classe A ou déjà passée par les modèles maison n'atteint aucun palier. La montée ne change pas le prix pour le titulaire. Le relevé chiffré compte les tours et le coût de chaque palier, les montées par raison, la part du léger, et le coût réel des tâches par origine, par mission et par crédit (visé : 0,02 $).

## Le monde

Le même code partout ; ce qui change d'un pays à l'autre, c'est **où dorment les données** et **le droit**.

| Région | Où sont les données | Comment | Ouverture |
|---|---|---|---|
| Union européenne, EEE | dans l'UE, garanti | juridiction `eu` des Durable Objects, de R2 et de D1 (celle qu'emploie déjà la porte) | phase 0, dès le lancement |
| États-Unis | aux États-Unis, garanti | juridiction `us`, déjà employée par la porte pour les agents | phase 1 |
| Royaume-Uni, Canada, Australie, Japon, et les pays suivants | près du titulaire, **sans garantie juridique** de Cloudflare | indication de lieu des Durable Objects (Europe de l'Ouest, Asie-Pacifique, Océanie...) | phase 2, pays par pays, après vérification du droit local (transferts, localisation imposée) |
| Suisse | en Suisse, garanti | Cloudflare n'a pas de juridiction suisse : une zone à part (workerd, le même code, chez un hébergeur suisse), ou, en attendant, l'UE avec l'accord du titulaire (la Suisse reconnaît la protection de l'UE) | quand les titulaires suisses payants couvrent les frais fixes de la zone |
| Pays qui imposent la localisation sans offre conforme | | | pas ouverts : non proposés à l'inscription, refusés par la porte (pas de liste d'attente, Julien, 01.12.2026) |

**Les modèles** (tableau plus haut) n'ont pas de garantie de région ([14](14-verifications-c1.md)) ; les données au repos restent dans la juridiction du titulaire.

**Les taxes** : TVA, taxes de vente, taxes numériques varient par pays. Stripe calcule et déclare ; pour ouvrir beaucoup de pays avec une petite équipe, un revendeur officiel (« merchant of record », qui porte les taxes à notre place contre quelques points de pourcentage) est une option à comparer.

## La sécurité, couche par couche

| Couche | Ce qu'on met en place | Dès |
|---|---|---|
| **Identité** | clés d'accès (passkeys) par défaut, double authentification obligatoire, appareils connus, sessions courtes ; une nouvelle preuve d'identité avant toute action sensible (brancher un compte, passer en « agir », confier un identifiant) | C1 |
| **Isolation** | une instance par titulaire, adressée par HMAC de l'identité vérifiée ; aucune base commune de contenu | C1 |
| **Chiffrement** | en transit partout ; au repos par Cloudflare, et **en plus** par une clé de données propre à chaque titulaire, enveloppée par une clé de zone ; le coffre (sessions, identifiants) a sa propre clé | C1 |
| **Sorties vers les modèles** | **les clés des fournisseurs n'existent que dans la passerelle** : une instance compromise ne peut pas appeler un modèle en direct, elle n'a rien pour s'authentifier ; la passerelle classe, pseudonymise, refuse en cas de doute (12) | C1 |
| **Moindre droit** | chaque Worker n'a que les liaisons dont il a besoin ; les connecteurs ne demandent que les autorisations des missions choisies | C1 |
| **Accès humain** | aucun membre de MEGGA ne lit un titulaire ; un accès d'urgence (« bris de glace ») demande deux personnes, est limité dans le temps, journalisé, et **notifié au titulaire** | C1 |
| **Chaîne de fabrication** | versions exactes des dépendances (déjà la règle du dépôt), liste des composants (SBOM), recherche de secrets et de failles connues à chaque PR, revue à deux, déploiement seulement par la CI et sur « Fusionne et déploie » | C1 |
| **Injection** | contenus lus balisés comme données, contrôle de cohérence séparé, sorties bornées, banc d'attaques à chaque PR (05) | C4 |
| **Détection** | journaux sans contenu, signaux d'anomalie (volume, destinataires nouveaux, refus de la passerelle), canaris et faux identifiants piégés (12), alertes (déjà dans l'atelier) | C1 |
| **Réponse aux incidents** | procédure écrite et répétée, notification à l'autorité sous 72 heures, information des titulaires concernés ([22](22-incidents-et-signalement.md), avec la coupure générale) | avant la version publique |
| **Preuves** | test d'intrusion en boîte noire par un prestataire en phase 1 puis chaque année, programme de signalement des failles, page publique de sécurité : nos engagements, sans nom de partenaire, détail technique ni résultat de test (décision de Julien, 27.11.2026, voir [12](12-confidentialite.md)) | phase 1 |
| **Certifications** | ISO 27001, puis SOC 2 type II quand les clients américains le demandent ; à vérifier : l'hébergement de données de santé (HDS en France) si le clone garde des documents médicaux | voir la feuille de route |

## La trésorerie : le client paie avant nous

- **Les abonnements se paient d'avance** (Stripe, au début du mois ou de l'année). Cloudflare et les fournisseurs de modèles facturent l'usage après coup, ou sur des crédits que l'on recharge par petites sommes. Chaque client payant finance son propre coût avant que nous ne le payions : **le besoin de trésorerie est négatif**.
- **Le seul coût sans recette, c'est le gratuit.** Il est tenu par une **valve** : le nombre de places gratuites ouvertes chaque mois est calculé sur la marge du mois précédent (par exemple, 10 % de la marge brute consacrés au gratuit). Au-delà, l'inscription est refusée : pas de liste d'attente (Julien, 01.12.2026). La croissance du gratuit suit celle des payants, automatiquement.
- **Des plafonds de dépense partout** : par titulaire (son instance coupe à son plafond, 10), par jour et par fournisseur (les plafonds de dépense des comptes de modèles), et une alerte si la dépense du jour dépasse la recette du jour.
- **Pas d'engagement de volume** auprès d'un fournisseur avant que le volume soit là.

## La feuille de route organique

Chaque phase s'ouvre sur un **déclencheur mesuré**, pas sur une date. **Règle : un coût fixe récurrent n'est pris que quand la marge brute des clients déjà là le couvre une fois et demie.**

| Phase | Déclencheur | Ce qui s'ouvre | Coûts fixes ajoutés |
|---|---|---|---|
| **0. Les premiers** | lancement | UE, EEE et Suisse seulement (les autres pays ne sont pas proposés à l'inscription) ; Free (places ouvertes par la valve), Plus avec les crédits de C4 ; mails et agenda (Gmail en mode non vérifié : Google limite alors l'app à 100 utilisateurs, ce qui suffit) ; modèles ouverts à la demande et Claude pseudonymisé | quelques dizaines de dollars par mois d'infrastructure ; juriste et assurance cyber (hors serveurs) |
| **1. Le produit tient** | environ 100 payants, ou la limite des 100 utilisateurs de Gmail | validation de sécurité de Google (accès restreints à Gmail) ; États-Unis ; Pro avec le navigateur à la demande (C6) ; test d'intrusion ; page publique de sécurité | la validation annuelle de Google, le test d'intrusion |
| **2. La croissance** | environ 1 000 payants | pays suivants, un par un (Royaume-Uni, Canada, Australie, Japon...) ; voix (C7) ; Local (C8) ; ISO 27001 lancée | certification, plateformes de voix en offre entreprise |
| **3. L'échelle** | environ 10 000 payants, ou une facture de modèles ouverts au-dessus de 3 600 $ par mois dans une zone | nos propres cartes graphiques dans cette zone ; zone Suisse quand ses payants la couvrent ; Ultra et avatar (C9) ; SOC 2 | cartes graphiques par zone, zone Suisse |
| **4. La référence** | environ 100 000 payants | informatique confidentielle, plusieurs fournisseurs de modèles par zone, équipe de sécurité dédiée | |

Les seuils sont des repères ; le vrai déclencheur est la règle de couverture par la marge, recalculée chaque mois à partir du relevé chiffré.

## Ce que ça change dans le dossier

- **09-infrastructure.md** : les pools de conteneurs, le régulateur, les cellules Postgres et la file Postgres ne s'appliquent plus au clone ; ils restent la référence de repli (moteur Python) et pour les agents d'entreprise. Les engagements de pannes et de sauvegardes y sont repris ici par instance.
- **12-confidentialite.md** : même règle ; les modèles maison commencent à la demande, les cartes viennent au seuil.
- **10-tarifs.md** : le coût d'infrastructure par titulaire passe d'environ 0,10 $ à environ 0,08 $ (0,01 $ endormi), et le coût fixe des cartes disparaît du lancement.
- **11-offre-locale.md** : le renfort et le veilleur sont l'instance cloud du titulaire, qui dort quand sa machine travaille.
- **08-lots.md** : C1 construit ce socle.

## Ce qu'il faut vérifier en C1

Résultats du 22.11.2026 : [14-verifications-c1.md](14-verifications-c1.md).

1. **Durable Objects** : limites (taille de la base par instance, mémoire, durée d'une requête), prix, comportement de l'hibernation avec une connexion en direct, juridictions disponibles (`eu`, `us`) et indications de lieu.
2. **Workflows** et **Browser Rendering** : prix, limites, respect des juridictions.
3. **Les modèles ouverts à la demande** : quels hébergeurs tiennent la zone UE, sans conservation, et leur prix au jeton ; Workers AI en particulier.
4. **La voie de Claude** dans chaque zone (directe, ou par AWS Bedrock en Europe) et la non-conservation.
5. **workerd** : faire tourner la même instance hors Cloudflare (pour la zone Suisse et la sortie possible).
6. **Le moteur TypeScript** : un prototype avant d'engager C1. Fait le 21.11.2026 : [clone/](../../clone/README.md), tout le cycle de vie d'un titulaire, essayé dans le vrai moteur des Workers (il reste les vrais connecteurs et les mesures de prix).

## Questions pour Julien

1. Tranchée le 22.11.2026 ([14](14-verifications-c1.md)) : le moteur en TypeScript, une instance par titulaire.
2. La règle de déclenchement des coûts fixes (couverts une fois et demie par la marge) et la valve du gratuit.
3. Tranchée en partie le 22.11.2026 ([14](14-verifications-c1.md)) : Workers AI au départ. Reste : nos cartes au seuil.
4. Le calendrier des certifications (ISO 27001 en phase 2) et la question de l'hébergement des données de santé.
