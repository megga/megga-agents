# Le parrainage des clients

Demande de Thomas (27.11.2026) : un client recommande MEGGA à un autre client, et les deux y gagnent. Le parrainage vaut pour les deux produits : **Clone Agent** (les titulaires, grand public) et **l'atelier** (les entreprises et leurs agents). Ce dossier est le contrat commun des trois parties du code : la porte du clone, l'atelier, la console.

## Les décisions de Thomas (27.11.2026)

| Question | Décision |
|---|---|
| Quels clients | les deux produits, chacun avec son propre parrainage : un titulaire parraine un titulaire, une entreprise parraine une entreprise |
| La récompense | des crédits des deux côtés, pour le parrain et pour le filleul |
| Le moment | au premier paiement du filleul (son premier abonnement payé), jamais à l'inscription |
| Le périmètre | tout : bases, règles, courriels automatiques, écrans des clients, console d'administration |

## Les règles

### Ce que chacun gagne

| | Clone Agent | Atelier |
|---|---|---|
| Le parrain | 100 crédits | 100 conversations |
| Le filleul | 100 crédits | 100 conversations |
| Plafond par parrain | 10 parrainages récompensés par année civile (1 000 crédits) | 10 par année civile |
| Où c'est réglé | `clone/commun/offres.ts` (`PARRAINAGE`) | réglage de l'atelier `parrainage`, modifiable par MEGGA dans la console |
| Durée de vie | **les crédits offerts ne périment pas** : ils servent après les crédits du mois et les recharges, et restent d'un mois à l'autre ; ils disparaissent avec le compte | des conversations ajoutées à l'enveloppe du mois en cours, comme une recharge (source « parrainage », prix 0) |

100 crédits, c'est une recharge (5 de prix de vente, environ 2 de coût pour MEGGA). Un parrainage récompensé coûte donc environ 4 à MEGGA pour un client payant gagné : moins d'un mois de marge d'un Plus.

### Le code et le lien

- Chaque client a **un code de parrainage** : 8 caractères tirés d'un alphabet sans confusion (`ABCDEFGHJKMNPQRSTUVWXYZ23456789`), créé à la première demande. Il peut le changer : l'ancien cesse de valoir, les filleuls déjà rattachés restent.
- **Clone** : le lien est `https://<console>/clone/inscription?parrain=<CODE>`. La console garde le code pendant toute l'inscription (champ du formulaire, modifiable) et le donne à la porte avec la naissance.
- **Atelier** : un compte d'entreprise se crée sur invitation de MEGGA. Le code se donne donc de deux façons : MEGGA le saisit en créant le client (console d'administration), ou l'entreprise le saisit elle-même dans son espace (« Une entreprise vous a recommandé MEGGA ? ») tant qu'elle n'a rien payé.
- Un code inconnu, désactivé, ou celui du client lui-même n'empêche jamais l'inscription : il est ignoré, et l'écran le dit.

### Le rattachement et la récompense

1. **Rattachement** : à la naissance du titulaire (clone), ou à la saisie du code (atelier). Une seule fois : un filleul a au plus un parrain, pour toujours. Le parrainage naît à l'état `inscrit`.
2. **Récompense** : au premier paiement d'un abonnement par le filleul (l'événement de Stripe qui encaisse l'abonnement, jamais une recharge, jamais un essai gratuit). Le filleul reçoit ses crédits ; le parrain les siens s'il n'a pas atteint son plafond de l'année.
3. **États** d'un parrainage :

| État | Sens |
|---|---|
| `inscrit` | rattaché, le filleul n'a pas encore payé |
| `recompense` | le filleul a payé : les deux sont crédités |
| `plafond` | le filleul a payé et reçu ses crédits ; le parrain avait atteint son plafond de l'année |
| `refuse` | refusé : même client Stripe que le parrain, ou geste de MEGGA (abus) ; personne n'est crédité |

Chaque crédit est donné **une seule fois**, même si Stripe relivre l'événement : la porte du clone garde dans l'annuaire ce qui a été versé à chacun (`verse_filleul`, `verse_parrain`) et l'instance refuse une clé déjà vue ; l'atelier donne une référence unique à chaque recharge (`parrainage:<filleul>:parrain`, `parrainage:<filleul>:filleul`), que la table des recharges refuse en double. Une remise qui échoue à mi-chemin (une instance injoignable) se reprend à la relivraison de l'événement.

### Les garde-fous

- **Pas d'autoparrainage** : un code ne vaut pas pour son propre compte ; au paiement, un filleul payé par le même client Stripe que son parrain est refusé (`refuse`, motif `meme_client`).
- **Le paiement réel** : rien n'est donné à l'inscription. Un faux compte ne rapporte rien tant qu'il ne paie pas un abonnement.
- **Le plafond** de 10 parrainages récompensés par an et par parrain.
- **MEGGA garde la main** : suspendre un code, refuser un parrainage encore `inscrit`, régler les montants (atelier), tout depuis la console d'administration. Chaque geste est écrit au journal de la console.
- **Un remboursement** ne reprend pas les crédits déjà donnés : MEGGA refuse les parrainages suspects avant leur récompense, et suspend le code d'un parrain qui abuse. À revoir si l'abus se voit.

### La confidentialité

- L'annuaire du clone ne garde que des identifiants opaques : qui a parrainé qui, l'état, les dates. Jamais un nom, jamais un courriel.
- Le parrain ne voit jamais qui sont ses filleuls : seulement des nombres (inscrits, récompensés, plafond). Ses courriels disent « une personne que vous avez invitée », jamais un nom.
- Chez le parrain, « inscrits » compte tous ceux qui se sont rattachés à son code, quel que soit leur état : un filleul récompensé (ou refusé) reste compté. Les totaux de MEGGA, eux, séparent les états (`inscrits` y est le nombre encore en attente de paiement).
- À l'effacement d'un titulaire : son code disparaît ; ses parrainages comme filleul disparaissent ; ceux où il était parrain perdent son identifiant (gardés pour les totaux, sans lien vers personne).
- Pour l'atelier, l'adresse des courriels est celle que l'entreprise a donnée à Stripe en payant (`customer_details.email`), gardée avec ses identifiants Stripe. Sans elle, pas de courriel : l'espace client montre tout de même ses parrainages.

## Les courriels automatiques

Tous en français, courts, de `notifications.megga.ai`, avec le gabarit des courriels de MEGGA. Aucun nom de filleul.

| Quand | À qui | Sujet | Ce qu'il dit |
|---|---|---|---|
| Un filleul s'inscrit avec le code | le parrain | « Quelqu'un a rejoint MEGGA grâce à vous » | une personne s'est inscrite avec votre lien ; vous recevrez 100 crédits (conversations) quand elle s'abonnera ; plafond de l'année déjà atteint : vos parrainages rapportent de nouveau dès le 1er janvier |
| Le filleul paie | le filleul | « 100 crédits offerts pour votre premier abonnement » | merci, 100 crédits ajoutés, ils ne périment pas (clone) ou s'ajoutent à ce mois (atelier) ; votre propre lien pour parrainer à votre tour |
| Le filleul paie | le parrain | « Votre parrainage vous rapporte 100 crédits » | la personne invitée s'est abonnée, 100 crédits ajoutés ; combien de parrainages il lui reste cette année |
| Le filleul paie, plafond atteint | le parrain | « Plafond de parrainages atteint » | merci ; vos parrainages rapportent de nouveau dès le 1er janvier |

**Clone** : c'est l'instance du titulaire qui écrit le courriel (elle seule connaît l'adresse, chiffrée) et l'envoie par la liaison Email Service du Worker (`COURRIEL`, expéditeur `COURRIEL_DE`). Sans liaison (les essais), rien ne part et rien ne casse. Chaque courriel s'ajoute aussi aux notifications de l'app.

**Atelier** : par la porte (`POST /admin/courriel`), comme les alertes. Un envoi en échec est journalisé et n'empêche jamais la récompense.

## Les données

### Clone : l'annuaire (D1, migration `0004_parrainages.sql`)

```sql
CREATE TABLE parrainage_codes (
  code TEXT PRIMARY KEY,
  titulaire TEXT NOT NULL,
  actif INTEGER NOT NULL DEFAULT 1,     -- 0 : changé par le titulaire ou suspendu par MEGGA
  suspendu INTEGER NOT NULL DEFAULT 0,  -- 1 : suspendu par MEGGA (le titulaire ne peut pas en créer un autre)
  cree_le INTEGER NOT NULL
);
CREATE INDEX parrainage_codes_titulaire ON parrainage_codes (titulaire, actif);
CREATE TABLE parrainages (
  filleul TEXT PRIMARY KEY,             -- un filleul, un parrain
  parrain TEXT,                         -- NULL : parrain effacé depuis
  code TEXT NOT NULL,
  etat TEXT NOT NULL DEFAULT 'inscrit', -- inscrit, recompense, plafond, refuse
  motif TEXT,                           -- meme_client, megga
  cree_le INTEGER NOT NULL,
  paye_le INTEGER,
  verse_filleul INTEGER NOT NULL DEFAULT 0,
  verse_parrain INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX parrainages_parrain ON parrainages (parrain, etat, paye_le);
```

### Clone : l'instance

Un réglage `credits_offerts` (le stock qui ne périme pas). La jauge devient : `reste = inclus + recharges + offerts - utilises`. Au changement de mois, ce qui a été pris dans les offerts s'en retire : `offerts -= max(0, utilises - inclus - recharges)`. `offrirCredits(cle, credits, raison)` est rejouable sans effet (la clé est gardée comme un événement de Stripe).

### Atelier (SQLAlchemy, comme les abonnements)

- `megga_parrainage_codes` : `code` (clé), `client`, `actif`, `suspendu`, `cree_le`.
- `megga_parrainages` : `filleul` (clé), `parrain` (vide si retiré), `code`, `etat`, `motif`, `cree_le`, `paye_le`.
- Réglage `parrainage` : `{actif, conversations_parrain, conversations_filleul, plafond_annuel}` ; par défaut `{true, 100, 100, 10}`.
- `abonnements.stripe[client].courriel` : l'adresse donnée à Stripe au paiement.

## Les routes

### Porte du clone

| Route | Qui | Ce qu'elle fait |
|---|---|---|
| `POST /interne/titulaires` avec `parrain` | la console | la naissance, plus le rattachement ; la réponse dit `parrainage: "rattache"` ou `"ignore"` |
| `GET /parrainage` | le titulaire (session) | `{code, lien_chemin, credits: {parrain, filleul}, plafond, annee: {recompenses, restants}, inscrits, recompenses, suspendu}` |
| `POST /parrainage/code` | le titulaire (session) | un nouveau code, l'ancien cesse de valoir ; refusé si MEGGA l'a suspendu |
| `GET /interne/admin/parrainages` | MEGGA (clé d'administration) | les totaux (codes, inscrits, récompensés, plafond, refusés, crédits donnés) et les 200 derniers parrainages (identifiants opaques) |
| `POST /interne/admin/parrainages/code` | MEGGA | `{titulaire, suspendu}` : suspendre ou rétablir le code d'un titulaire |
| `POST /interne/admin/parrainages/refuser` | MEGGA | `{filleul}` : refuser un parrainage encore `inscrit` |

La récompense part du webhook de Stripe existant (`POST /stripe`), au premier paiement d'une offre.

### Atelier

| Route | Qui | Ce qu'elle fait |
|---|---|---|
| `GET /atelier/clients/{id}/parrainage` | MEGGA ou le client | son code, les montants, ses nombres, son parrain s'il en a un (son état seulement), s'il peut encore saisir un code |
| `POST /atelier/clients/{id}/parrainage/code` | MEGGA ou le client | un nouveau code |
| `PUT /atelier/clients/{id}/parrain` | MEGGA ou le client | `{code}` : rattacher ce client à un parrain ; refusé après un paiement ou s'il a déjà un parrain |
| `GET /atelier/parrainages` | MEGGA | totaux, réglage, tous les parrainages |
| `PUT /atelier/parrainage` | MEGGA | le réglage (montants, plafond, actif) |
| `POST /atelier/parrainages/{filleul}/refuser` | MEGGA | refuser un parrainage encore `inscrit` |
| `PUT /atelier/parrainage/codes/{client}` | MEGGA | `{suspendu}` : suspendre ou rétablir le code d'un client |

La récompense part de `traiter` (routes_stripe.py) : quand un abonnement est payé pour la première fois.

## Les écrans

### Les clients

- **Clone, « Parrainage »** (menu du clone) : ce que chacun gagne, le lien à copier et à partager, le code, les nombres (inscrits, récompensés, restants cette année), « Changer de code ». Une phrase sur la confidentialité : « Vous ne voyez jamais qui s'est inscrit, seulement combien. »
- **Clone, inscription** : le champ « Code de parrainage (facultatif) », prérempli depuis le lien ; après l'inscription, un mot si le code a été ignoré.
- **Atelier, espace client, « Parrainage »** : son code et un message prêt à envoyer, les nombres, et tant qu'il n'a rien payé et n'a pas de parrain : « Une entreprise vous a recommandé MEGGA ? » avec le champ du code.

### La console d'administration

- **Payants, « Parrainage »** (atelier) : le réglage (montants, plafond, actif), les totaux, la liste des parrainages avec leur état, « Refuser », et la suspension d'un code.
- **Clones, « Parrainage »** : les totaux et la liste (identifiants opaques), « Refuser », « Suspendre le code ».
- **Création d'un client** : le champ « Code de parrainage » (facultatif).

## Les essais

- Clone (`cd clone && npm test`) : la naissance avec un code bon, inconnu, suspendu ; l'autoparrainage ; la récompense au premier paiement d'une offre et pas d'une recharge ; l'événement relivré ne donne rien de plus ; la remise reprise après un échec ; le plafond ; le même client Stripe ; la jauge et les crédits offerts d'un mois à l'autre ; l'effacement ; les routes d'administration.
- Atelier (`pytest tests/test_parrainage.py`) : les mêmes cas, plus le réglage et les courriels (faux envoi).
- Console (`npx vitest`, et les essais de bout en bout du clone) : la lecture du lien d'inscription, les écrans et les routes de l'API.

## Ce qui reste ouvert

- Les montants (100 et 100, plafond 10) sont un point de départ : à revoir sur les chiffres des trois premiers mois.
- Le site public (megga.ai) n'est pas dans ce dépôt : la page d'arrivée d'un lien de parrainage d'entreprise y reste à faire.
- La refonte de la facturation du clone (PR #202, dépassement et trésorerie) touche la même jauge : la seconde des deux à être fusionnée reprend l'autre.
