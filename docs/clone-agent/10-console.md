# 10. La console de MEGGA, recentrée

Écrit le 21.11.2026, à la demande de Julien, après lecture du cadrage. Ce fichier dit ce que le clone change pour la console de MEGGA, déjà en service. C'est une proposition : rien n'est construit avant l'accord de Julien.

## Où en est la console

Elle est en ligne sur console.megga.ai, déployée depuis `main` (depuis le 01.12.2026 ; avant, depuis la branche `megga/console-vitesse`). Elle a été pensée pour des dizaines, puis des centaines d'agents d'entreprise.

| Écran | Ce qu'il montre aujourd'hui |
|---|---|
| Vue d'ensemble | la santé de chaque agent (en bonne santé, des soucis, écart de version, en panne, silencieux), tours, personnes et coût par jour, outils, délais de réponse, la carte des clients par pays |
| Analyses | conversations et vocaux par jour, coût par modèle, par client et par conversation |
| Clients | un client par ligne, avec son nom ; sa fiche : suivi, versions, accès, alertes, installation |
| Alertes | les règles à seuils et leurs envois |
| Installations | les installations chez le client, pilotées à distance |
| Clients payants | forfaits, enveloppe de conversations, recharges, Stripe, revenu et marge |
| Tarifs, Comptes, Équipe, Journal | les prix d'achat, les comptes de la console, les rôles, chaque geste de MEGGA |

Ses chiffres viennent du relevé chiffré : chaque agent envoie ses nombres toutes les quinze minutes, jamais un texte, un nom ni un numéro.

## Ce qui ne bouge pas

1. **Des chiffres, jamais de contenu.** C'est déjà la règle de la console (décision de Julien du 20.11.2026) et c'est le principe 2 du cadrage. Aucun écran de MEGGA ne montrera ce qu'un clone lit, écrit ou retient.
2. **Le relevé chiffré** reste la seule source des écrans. Le clone y ajoute des nombres, pas un autre canal.
3. **Les alertes à seuils, le journal, les rôles, Stripe** (forfait, enveloppe, recharge sous un seuil) servent tels quels.
4. **Les agents d'entreprise** gardent leurs écrans : rien ne change pour Four Seasons ni MEGGA Estates.
5. **La base de la console** : mêmes composants, même mise en page. On range autrement, on ne refait pas.

## Ce que le clone change

| Sujet | Aujourd'hui | Avec le clone | Lot |
|---|---|---|---|
| L'échelle | une ligne par client, lue par pages de 50 | des dizaines de milliers de titulaires : des totaux par zone et par cellule, et une grille paginée de 9 titulaires (06.12.2026) | C1 |
| L'identité | le nom de l'entreprise | un identifiant opaque : ni nom, ni courriel, même pour MEGGA | C1 |
| La santé | un conteneur par client : démarré, version, pannes | les pools (conteneurs, tours en cours, marge), la file (taille, retard), les cellules (remplissage), la version de l'image par pool | C1 |
| L'unité vendue | la conversation : une personne servie sur une journée | l'action ou la mission, avec son coût | C4 |
| Les analyses | tours, personnes, jetons, coûts, outils, voix, délais | en plus : actions par domaine et par genre, coût par mission, coût d'ingestion, minutes de navigateur | C3, C4, C6 |
| La ressemblance | rien | part des brouillons envoyés sans retouche, distance entre le brouillon et ce qui part, en nombres | C5 |
| Le produit | rien | temps jusqu'au premier service, part des domaines en « agir », rétention à 30 et 90 jours | C2, C5 |
| Les alertes | par client : silence, panne, écart de version, échecs, plafond, coût, secrets masqués | en plus : pool trop chargé, file en retard, cellule pleine à 70 %, injection détectée, refus de la sécurité par ligne, clé demandée pour un autre titulaire | C1, C4 |
| Les clients payants | MEGGA abonne une entreprise et lui envoie son lien de paiement | le titulaire s'abonne seul : la console suit des cohortes (en essai, payant, parti) et les options (voix, avatar, zone Suisse, app ordinateur) | C1, prix après C4 |
| Les gestes de MEGGA | créer un client, régler l'avancé, reprendre la main, forcer une version | sur un clone, MEGGA ne règle rien et ne lit rien : elle peut seulement le couper, ou entrer par un accès de support que le titulaire a ouvert lui-même | C1, C4 |

Pools et cellules viennent de [09-infrastructure.md](09-infrastructure.md). Pour le clone, [13-architecture-mondiale.md](13-architecture-mondiale.md) les remplace par une instance par titulaire : les lignes de ce fichier qui en parlent sont à reprendre avec les écrans des clones, en C1.

## Les écrans, un par un

**Décidé par Julien le 21.11.2026** : la console reste une seule console. En tête de chaque écran, un choix entre deux populations : **Entreprises** et **Clones**. Les entreprises gardent l'affichage d'aujourd'hui.

| Écran | Côté Clones |
|---|---|
| Vue d'ensemble | l'état de chaque pool et de chaque cellule, par zone ; titulaires inscrits, actifs du jour, en essai ; les soucis en cours de la plateforme |
| Analyses | les mêmes courbes, comptées en actions et en missions ; la ressemblance et les mesures du produit |
| Clients | une grille de tous les titulaires, 9 par page (décision du 06.12.2026, plus bas). La fiche, titrée par l'e-mail, montre les nombres du titulaire (pour sa facture) et son état, jamais son portrait ni son journal |
| Alertes | les mêmes règles, avec les nouvelles mesures de la plateforme et de la sécurité |
| Clients payants | les cohortes, le revenu et la marge par forfait ; plus de ligne par personne |
| Monde | les titulaires par pays, et les cellules de chaque zone |
| Journal | les gestes de MEGGA sur un clone (coupure, accès de support), que le titulaire lit aussi de son côté |
| Installations, Tarifs, Équipe, Comptes | inchangés |

## Ce qu'il faut dans le moteur avant tout écran

Aucun écran des clones ne peut être honnête avant que ces nombres existent.

- Un relevé chiffré **par pool et par cellule**, à côté du relevé par agent (C1).
- Les nouveaux genres du journal du noyau : `injection_detectee`, actions par domaine et par genre, validations avec ou sans retouche, minutes de navigateur (C4 à C6).
- Une lecture des relevés **en totaux**, sans passer par chaque titulaire : la route d'aujourd'hui rend 50 clients par page.
- Le journal des gestes de MEGGA sur un clone, lisible par le titulaire, la coupure, et la relance à deux personnes (C1).

## L'ordre proposé

| Quand | Ce que la console reçoit |
|---|---|
| Avec C1 | le choix Entreprises ou Clones, la santé des pools et des cellules, les totaux de titulaires, les alertes de la plateforme, la recherche par identifiant, la coupure et la relance |
| Avec C3 | le coût d'ingestion |
| Avec C4 | les actions par domaine et par genre, le coût par mission, les injections détectées, les forfaits comptés en missions |
| Avec C5 | la ressemblance et la rétention |
| Avec C6 | les minutes de navigateur et les recettes en échec |

Avant C1, rien à changer dans la console : elle sert les agents d'entreprise, et le cadrage ne les touche pas.

## Décidé par Julien (21.11.2026)

**Couper un clone** : une seule personne de MEGGA, tout de suite. Couper, c'est mettre le clone en pause : il n'agit plus, et ce geste ne peut rien faire de dangereux. Exiger deux personnes ferait attendre une coupure urgente, par exemple pendant une injection. Le geste est noté au journal, et le titulaire est prévenu.

**Deux personnes** : seulement pour ce qui rouvre un accès, c'est-à-dire relancer un clone coupé par MEGGA. Cela remplace la règle du cadrage (`07-securite-conformite.md`), qui demandait deux personnes pour couper.

**Le support, en trois niveaux** :
1. **Le clone d'abord** : la plupart des questions trouvent leur réponse dans son journal, que le titulaire lit lui-même.
2. **MEGGA ne voit que les chiffres** : l'état, les erreurs, les volumes, la version, les coûts. Ça suffit pour la plupart des pannes.
3. **Le contenu, seulement sur demande du titulaire** : il ouvre lui-même un accès depuis l'app, limité à ce qui pose problème (une action, une conversation) et à une durée courte (24 heures par exemple). L'accès est noté dans son journal, et il peut le fermer à tout moment. Sans ce geste, personne chez MEGGA ne lit rien.

C'est la règle déjà posée pour les entreprises le 20.11.2026.

## Décidé par Julien (06.12.2026) : tous les clones, en grille

L'écran Clones suit la toile. Cette décision remplace la règle de C1.6 (des totaux, une recherche exacte, jamais de liste).

- **Une grille de tous les titulaires**, 9 cartes par page, du plus récent au plus ancien. Chaque carte : l'e-mail, la date d'inscription, le forfait, le pays et l'état.
- **Les filtres** : État (actif, inactif, coupé), Forfait, Inscription (cette semaine : les 7 derniers jours ; ce mois : depuis le 1er). Actif : venu dans les 7 derniers jours, comme « Actifs sur 7 jours » ; inactif : pas venu depuis, ou jamais ; coupé : coupé par MEGGA, quelle que soit sa dernière visite.
- **La recherche** par morceau d'e-mail, sans les majuscules. La recherche exacte (identifiant, identifiant de support, e-mail entier) reste.
- **La fiche** est titrée par l'e-mail et s'ouvre par l'identifiant opaque depuis la grille.

Ce qui ne change pas : l'annuaire de la porte ne garde ni nom ni e-mail. La porte rend la page (`POST /interne/admin/titulaires`, à la clé d'administration) sans adresse ; la console lit les adresses dans sa propre base, y cherche le morceau d'e-mail et n'envoie à la porte que les identifiants opaques trouvés (au plus 1 000 ; au-delà, la recherche est refusée). Chaque page lue compte : 120 par heure et par membre, recherches comprises, puis refus. Chaque page lue est notée au journal (`clones.liste`, décision du 06.12.2026 après la relecture de sécurité) : les filtres, la page et le total ; pour une recherche, l'empreinte du morceau et sa longueur, jamais le morceau lui-même ni un e-mail. Toute recherche par morceau compte aussi dans les 30 recherches de l'heure.
