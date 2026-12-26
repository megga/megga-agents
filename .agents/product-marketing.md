# Contexte marketing de MEGGA

**Version du document :** v2 (brouillon, à valider par Julien)
**Mis à jour :** 2026-12-11

Ce fichier est lu par les skills de rédaction (`copywriting`, `copy-editing`, `product-marketing`) avant d'écrire pour le site, les e-mails ou le marketing. Il dit à qui MEGGA parle, avec quelles preuves et contre quelles objections.

La voix (traits, matrice du ton, lexique, mots bannis, règles par canal) est dans [docs/VOIX.md](../docs/VOIX.md) et n'est pas répétée ici. En cas d'écart entre les deux fichiers, VOIX.md fait foi.

Tout ce qui suit vient du dépôt au 11.12.2026. Les lignes marquées `[À FOURNIR]` attendent Julien : rien n'y a été inventé.

---

## Les deux offres

MEGGA vend deux choses sur le même moteur. Le site met MEGGA Agent en avant (décision de Julien du 11.12.2026). Les agents d'entreprise restent dans ce fichier pour les pages et les textes qui leur seront consacrés plus tard.

| | Agents d'entreprise | MEGGA Agent (projet Clone Agent) |
|---|---|---|
| Qui l'achète | une entreprise, d'abord une agence immobilière | une personne, pour elle-même |
| Ce que fait l'agent | il représente l'entreprise auprès de ses clients : il accueille, répond, retient, rappelle | il travaille à la place de la personne, dans ses propres comptes |
| Canal principal | WhatsApp, vocaux, voix | l'app (app.megga.ai), WhatsApp, vocal |
| Client | Four Seasons Properties (Genève, Marbella, Dubaï), avec l'agente Alix | ouvert au paiement, essai de 14 jours |
| Sources | `docs/plan.md`, `clients/four-seasons-properties.yaml`, `packs/immobilier/` | `docs/clone-agent/`, `clone/commun/offres.ts` |

"MEGGA Agent" est le nom que portent les e-mails du clone. Le nom public du produit reste ouvert dans `docs/clone-agent/01-concept.md` (Clone, Double ou Twin). `[À TRANCHER]`

---

## Le produit

### MEGGA Agent

**En une phrase :** chacun crée son clone en lui parlant, et lui laisse ce qu'il n'aime pas faire sur un ordinateur ; le clone écrit comme lui, décide comme lui et agit dans ses propres comptes.

**Ce qu'il fait :** il trie et répond aux e-mails, gère l'agenda, relance, remplit les formulaires, range les factures et suit l'administratif. La personne règle, domaine par domaine, ce que le clone fait seul et ce qu'il lui soumet. Les actions qui attendent son accord passent par la file « À valider ».

**Catégorie :** assistant personnel qui agit (le rayon où le lecteur cherche : « assistant IA pour mes e-mails », « déléguer l'administratif »). `[À CONFIRMER]`

**Type :** abonnement en ligne, payé sur le web (Stripe), jamais dans les magasins d'applications.

**Grille** (`docs/clone-agent/26-paiement.md`, `clone/commun/offres.ts`) :

| | Plus | Pro | Ultra |
|---|---|---|---|
| Au mois | 20 | 100 | 200 |
| À l'année (deux mois offerts) | 199 | 990 | 1 990 |
| Crédits par mois | 400 | 2 000 | 4 500 |

Prix en francs suisses en Suisse et au Liechtenstein, en euros ailleurs, taxes comprises. Pas d'offre gratuite : un essai de 14 jours à 50 crédits, avec carte, une fois par personne. Une tâche vaut 1 crédit, une démarche sur un site 6, une minute de vocal 4. Crédits en plus : 6, 5,5 et 5 centimes selon l'offre. Parrainage : 100 crédits au parrain et 100 au filleul, au premier vrai paiement.

### Agents d'entreprise (immobilier d'abord)

**En une phrase :** un agent au nom de l'agence, sur WhatsApp, qui répond aux clients et aux courtiers, cherche dans le catalogue de biens, rédige les annonces et tient le site à jour.

**Ce qu'il fait** (`packs/immobilier/`) : recherche de biens dans le catalogue de l'agence, rédaction des annonces en français et en anglais à partir des mots du courtier et des photos, gestion des annonces du site (créer, masquer, réécrire, avec un oui avant chaque changement), carnet de contacts, point du matin.

**Installation :** hébergée par MEGGA dans la zone du client (Suisse, Europe, États-Unis), ou chez le client sur son propre serveur (offre premium).

**Prix :** `[À FOURNIR]` (forfaits de l'atelier, non publics dans le dépôt).

---

## Le public

### MEGGA Agent

Toute personne majeure qui perd du temps sur des tâches numériques. Les premiers profils visés (`01-concept.md`) :

| Profil | Ce qui pèse | Ce que le clone fait d'abord |
|---|---|---|
| Indépendant, freelance, artisan | e-mails clients, devis, relances, factures | répondre aux demandes, relancer les impayés, ranger les factures |
| Parent actif | école, activités, santé, papiers | agenda familial, inscriptions, formulaires |
| Cadre débordé | boîte mail, agenda, notes de frais | tri et réponses, calage de réunions |
| Senior peu à l'aise avec le numérique | portails administratifs, banque, santé | démarches en ligne, rappels |
| Personne qui déménage ou change de travail | des dizaines de démarches à la suite | changements d'adresse, résiliations |

Hors cible : les mineurs, et les métiers tenus au secret professionnel (médecin, avocat).

**Ce qu'on « engage » le clone à faire :**
- vider la boîte mail sans y passer la soirée ;
- ne plus oublier une relance, une facture ou un rendez-vous ;
- déléguer une démarche administrative de bout en bout.

### Agences immobilières

**Entreprises visées :** agences de prestige, plusieurs pays, catalogue de biens et site à tenir. `[À CONFIRMER : taille, pays, segment]`

| Personne | Ce qui compte pour elle | Sa difficulté | Ce que l'agent lui apporte |
|---|---|---|---|
| Direction de l'agence | l'image, le temps de réponse aux acheteurs | `[À FOURNIR]` | `[À FOURNIR]` |
| Courtier | vendre, pas rédiger | écrire chaque annonce en deux langues | il dicte un vocal, l'annonce est prête à relire |
| Gestionnaire du site | des annonces justes et à jour | `[À FOURNIR]` | `[À FOURNIR]` |

---

## Le problème

**MEGGA Agent :** une bonne part du temps devant un ordinateur ne demande ni talent ni envie. Ces tâches sont personnelles (il faut savoir qui on est et comment on parle) et éparpillées (dix sites, trois boîtes mail, des portails sans API).

**Pourquoi les solutions actuelles ne suffisent pas** (`01-concept.md`, à vérifier par une vraie veille) :
- les assistants répondent à des questions, mais ne connaissent pas assez la personne pour agir à sa place ;
- les agents qui agissent ne connaissent pas la personne et n'écrivent pas comme elle ;
- les assistants de messagerie écrivent « dans votre style », sur un seul canal, sans agir.

**Ce que ça coûte au lecteur :** `[À FOURNIR : heures par semaine, chiffre mesuré]`. Le dossier estime qu'un crédit évite environ 3 minutes de travail, soit environ 20 heures rendues par mois avec Plus. C'est une estimation de `10-tarifs.md`, pas une mesure : elle ne s'écrit pas sur le site tant qu'elle n'est pas mesurée.

**La tension :** confier ses comptes à une IA fait peur (qu'elle se trompe, qu'elle parle à la place de la personne, que ses données partent ailleurs).

**Agences immobilières :** `[À FOURNIR]`

---

## La concurrence

Les concurrents ne sont jamais nommés dans les textes publics (VOIX.md). Cette section sert à se situer.

**Directe :** les services qui créent un double conversationnel d'une personne. Ils parlent comme elle, mais n'agissent pas dans ses comptes.
**Secondaire :** les agents navigateur des grands laboratoires et les outils d'automatisation branchés sur des centaines d'applications. Ils agissent, mais ne connaissent pas la personne.
**Indirecte :** faire soi-même, ou un assistant humain. `[À COMPLÉTER]`

Immobilier : `[À FOURNIR]`

---

## Ce qui distingue MEGGA

- Le clone connaît la personne, écrit comme elle et agit dans ses comptes ; les trois ensemble.
- L'onboarding tient en une conversation, avec un premier service rendu en moins de 20 minutes (objectif de `README.md` du clone, pas encore mesuré).
- La personne règle elle-même l'autonomie, domaine par domaine, et voit tout dans le journal.
- Les données restent dans leur zone (Suisse, Europe, États-Unis). Aucun texte brut ne part vers un modèle extérieur ; une donnée sensible ne quitte jamais la zone (`12-confidentialite.md`).
- Une action n'est dite faite que si l'outil l'a confirmée.

Pour les annonces immobilières : chaque phrase de l'annonce a sa source (les faits, les mots du courtier, les photos). Rien de plausible n'est ajouté, aucune condition n'est adoucie (`packs/immobilier/redaction.py`).

---

## Objections

| Objection | Réponse (un fait, sans pression) |
|---|---|
| « Je ne veux pas qu'une IA envoie des messages à ma place. » | Vous choisissez, domaine par domaine, ce qu'il fait seul. Le reste attend votre oui dans « À valider ». |
| « Où vont mes e-mails ? » | Ils restent dans votre zone. Le texte brut ne part jamais vers un modèle extérieur. MEGGA suit la santé de votre clone, jamais ce qu'il lit ou écrit. |
| « Et s'il se trompe ? » | `[À FOURNIR : la réponse de Julien]` |
| « 20 par mois pour un assistant ? » | `[À FOURNIR]` |

**Anti-persona :** les mineurs ; les métiers tenus au secret professionnel ; celui qui veut un clone pour se faire passer pour quelqu'un d'autre.

---

## Changer de solution

**Ce qui pousse :** `[À FOURNIR]`
**Ce qui attire :** `[À FOURNIR]`
**L'habitude :** `[À FOURNIR]`
**L'inquiétude :** confier ses comptes ; une voix ou un visage cloné ; l'erreur envoyée à un client. `[À CONFIRMER]`

---

## Les mots des clients

Aucune phrase de client n'est encore relevée dans le dépôt. C'est la section qui manque le plus : quelques phrases exactes d'utilisateurs de l'essai ou de courtiers de Four Seasons valent plus que tout le reste.

**Comment ils décrivent le problème :** `[À FOURNIR, mot pour mot]`
**Comment ils décrivent MEGGA :** `[À FOURNIR, mot pour mot]`

**Accroches déjà écrites** (`docs/clone-agent/README.md`, à tester) :
- « Votre agent, c'est vous. »
- « Un agent qui vous ressemble. »
- « Créez votre clone IA. »

**Mots à employer, mots bannis :** voir le lexique de VOIX.md.

**Glossaire :**

| Terme | Sens |
|---|---|
| Titulaire | la personne que le clone représente (terme interne ; sur le site, « vous ») |
| À valider | la file des actions qui attendent le oui de la personne |
| Portrait | ce que le clone sait de la personne, qu'elle relit et corrige |
| Crédit | l'unité de consommation : 1 tâche, 6 pour une démarche sur un site, 4 par minute de vocal |
| Zone | là où tournent l'agent, sa base et ses fichiers, et où les données restent |

---

## Valeurs de la marque

Proposées d'après ce que le produit refuse déjà. Chaque valeur attend de Julien ce qu'elle coûte à MEGGA : sans coût, ce n'est qu'un slogan.

**1. Vous gardez la main.** Vous voyez tout ce que votre clone a fait, vous pouvez tout arrêter et tout effacer.
*Nous coûte :* `[À FOURNIR]`

**2. Vos données restent les vôtres.** Elles restent dans leur zone, et MEGGA ne lit ni vos e-mails ni vos conversations.
*Nous coûte :* `[À FOURNIR]`

**3. Rien n'est dit fait sans preuve.** Une action n'est annoncée que confirmée ; une annonce n'affirme que ce qui a une source.
*Nous coûte :* `[À FOURNIR]`

**4. Une seule identité.** Le clone dit qu'il est une IA. Il ne dit jamais sur quel modèle il tourne.
*Nous coûte :* `[À FOURNIR]`

**Où chacune est tenue :**
1. La file « À valider » et le curseur d'autonomie (`docs/clone-agent/05-actions.md`).
2. Les zones et le sas de pseudonymisation (`docs/plan.md`, `docs/clone-agent/12-confidentialite.md`).
3. Les principes du clone (`docs/clone-agent/README.md`, principe 4) et les consignes de `packs/immobilier/redaction.py`.
4. `docs/clone-agent/11-offre-locale.md`, « Une seule identité ».

---

## Voix

Voir [docs/VOIX.md](../docs/VOIX.md). Rappel des cinq traits : précise, calme, experte, directe, légère par touches. Référence : Linear.

---

## Preuves

**Chiffres :** `[À FOURNIR]`. Aucun chiffre d'usage mesuré dans le dépôt. Les « 20 heures rendues par mois » et le « premier service en 20 minutes » sont des objectifs ou des estimations : ils restent hors du site tant qu'ils ne sont pas mesurés.
**Clients :** Four Seasons Properties a sa configuration dans `clients/`. Le nommer sur le site demande leur accord. `[À DEMANDER]`
**Témoignages :** `[À FOURNIR]`

| Thème | Preuve disponible |
|---|---|
| Les données restent dans leur zone | architecture décrite dans `docs/plan.md` (zones Suisse, Europe, États-Unis) |
| Vous validez avant l'envoi | la file « À valider » est en service dans l'app |
| La ressemblance | `[À MESURER : part des brouillons envoyés sans retouche]` |

---

## Objectifs

**Objectif :** `[À FOURNIR]`
**Action visée sur le site :** commencer l'essai de 14 jours (« Créer mon compte »). `[À CONFIRMER]`
**Chiffres actuels :** `[À FOURNIR]`

Le site megga.ai est masqué depuis le 02.12.2026 (`site/README.md`). La vitrine attend la fin du logiciel. Les pages se rédigent dans la maquette, qui fait foi, jamais dans `site/public/`.

---

## Enseignements (Learnings)

*Décisions et leçons tirées de ce qui a été publié. Les plus récentes en haut. Environ 20 lignes actives au plus.*

| Date | Enseignement | Preuve | S'applique à | Statut |
|---|---|---|---|---|
| 2026-12-11 | Le site megga.ai présente d'abord MEGGA Agent, l'offre pour une personne ; les agents d'entreprise passent au second plan. | décision de Julien | site, e-mails, marketing | active |

---

## Historique

*Le plus récent en haut. Une ligne par révision : ce qui a changé et pourquoi.*

- v2 (2026-12-11) : le site met MEGGA Agent en avant (décision de Julien) ; ajouté aux Enseignements.
- v1 (2026-12-11) : premier brouillon, tiré du dépôt (VOIX.md, plan.md, dossier Clone Agent, pack immobilier). La voix renvoie à VOIX.md ; les trous sont marqués pour Julien.
