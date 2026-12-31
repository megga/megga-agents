# Lot 11 : le catalogue complet d'agency-agents

Décision de Julien (20.11.2026) : la plateforme doit pouvoir répondre à n'importe quelle demande de n'importe quel client, donc tous les agents du dépôt [agency-agents](https://github.com/msitarzewski/agency-agents) (licence MIT) deviennent des modèles prêts à l'emploi. L'agent sur mesure, installé pour un client dans son environnement, reste à part. Rien n'est déployé sans « Fusionne et déploie » de Julien.

Le lot a d'abord été préparé au-dessus des lots 9 et 10, encore ouverts. Cette version le porte seul sur `main` : le catalogue ne dépend que de son propre chargement, écrit ici, et de réglages que `main` connaît déjà.

## Ce qui est installé

Les 283 agents du commit `8ae6164602c95ca78828b148b9052460ee426885`, un fichier par agent, rangés par catégorie : `atelier/gabarits/catalogue/<catégorie>/<id>.md`. L'id est le nom du fichier source (`security-architect`, `unity-architect`...). Aucun n'est écarté. Les deux modèles écrits dans le code (`generaliste`, `immobilier`) ne changent pas et passent en premier.

| Catégorie | Agents | Catégorie | Agents |
|---|---|---|---|
| engineering | 66 | sales | 9 |
| specialized | 59 | project-management | 7 |
| marketing | 37 | paid-media | 7 |
| game-development | 21 | support | 6 |
| gis | 13 | spatial-computing | 6 |
| security | 12 | product | 6 |
| design | 10 | academic | 6 |
| testing | 9 | finance | 5 |
| | | healthcare | 3 |
| | | research | 1 |

## Comment

`scripts/catalogue_agency_agents.py <clone d'agency-agents>` lit chaque agent au commit épinglé (`git show`, quel que soit l'état du clone) et réécrit tout le catalogue ; `--verifier` compare sans écrire, `--liste` donne la liste en Markdown. Même commit, mêmes socles, même résultat.

- **L'en-tête** : le nom et la description de la source (en anglais), `metiers` (une liste prise dans `catalogue/_metiers.yaml`, vide quand aucun ne convient), la catégorie, le ton, les garde-fous, la source (dépôt, chemin, commit, MIT) et, s'il a fallu changer le texte, `adapte`.
- **Les consignes** : le socle `catalogue/_catalogue.md`, les garde-fous de l'en-tête, puis le rôle. Le rôle est le texte de l'agent, en anglais, raccourci pour que le tout tienne dans les 8 000 caractères de `Config` : sans blocs de code, emojis, filets ni tirets longs (`noyau.typographie`) ; d'abord l'introduction, l'identité, les règles et la mission, puis le reste tant qu'il y a la place.
- **En anglais** : les agents servent dans toutes les langues, donc tout ce qu'ils lisent est en anglais, comme le rôle de la source : le socle, les garde-fous et le ton (« professional, clear and precise, formal address »). L'agent répond toujours dans la langue de la personne (décision de Julien, 21.11.2026).
- **Le socle** : répondre dans la langue de la personne, d'après ce qu'on sait de l'entreprise et ce que rendent les outils ; ne jamais faire comme si une action avait eu lieu ; ne confirmer ni commande, ni rendez-vous, ni paiement ; aucun avis médical ni juridique ; le 112 en cas de danger ; ni attaquer, ni surveiller, ni tromper quelqu'un, ni contourner une protection ; aucune donnée bancaire, aucun mot de passe.
- **Les réglages** : ceux du généraliste (métier `general`, aucun pack, voix par défaut). Sur `main`, l'agent n'a ni le transfert à un humain ni les demandes notées : le socle ne promet donc pas de « transmettre » une question, il invite la personne à s'adresser à l'équipe. Quand ces outils arriveront, le socle les nommera et le script réécrira le catalogue.
- **Les règles par pays** : `catalogue/_regles/<metier>/<PAYS>/<sujet>.md`, une fiche par sujet, écrite par MEGGA, avec ses sources officielles, le jour où elles ont été lues et celui où les relire. `noyau/regles.py` les vérifie et les exporte dans `clone/commun/regles.json` ; dans le clone, un agent dont le métier en a une les lit avec l'outil `lire_regle`. `python -m noyau.regles --a-relire` liste celles à relire dans les deux semaines, chaque lundi en CI (`regles-a-relire.yml`).
- **Les loyers de référence en France** : `catalogue/_loyers/FR`, un arrêté par territoire encadré avec sa source, ses dates et le secteur de chaque commune (`arretes.yaml`), les montants (`montants.csv`) et les quartiers de Paris. `noyau/loyers.py` les contrôle et les exporte dans `clone/commun/loyers.json` ; dans le clone, un agent de l'immobilier les lit avec l'outil `loyer_reference`, qui redemande un fait manquant au lieu de le deviner. `python -m noyau.loyers --a-relire` suit le même lundi.
- **Les routes** : les mêmes que pour les autres modèles (`POST /clients`, `POST /clients/{id}/gabarit`) ; `GET /gabarits` rend les deux modèles écrits dans le code puis le catalogue, avec `categorie`, `garde_fous` et `source`. Les consignes d'un modèle du catalogue sont reconnues comme celles d'un modèle (`regles.consignes_de_gabarit`) : un client peut passer de l'un à l'autre.
- **Le chargement** vérifie tout à l'import : un fichier mal formé, une source qui n'est pas MIT, un agent de `security` sans le garde-fou sécurité ou des consignes trop longues arrêtent l'import, donc la CI et le démarrage de l'atelier.

## Changer un modèle

Un modèle ne se change pas à la main dans le catalogue : la prochaine exécution du script effacerait le changement. Il s'inscrit dans `ADAPTATIONS` (`scripts/catalogue_agency_agents.py`), avec `adapte`, qui dit ce qui a changé. Les métiers font exception : ils s'écrivent dans l'en-tête, et le script les y reprend. Un nouveau modèle entre sans métier ; `tests/test_specialistes.py` échoue tant qu'il n'en a pas reçu un ou rejoint la liste de ceux qui n'en ont pas.

Un client créé auparavant garde l'ancien texte dans sa configuration. L'empreinte SHA-256 de ses anciennes consignes entre donc dans `ANCIENNES_CONSIGNES` (`atelier/gabarits/__init__.py`), sinon l'atelier les prend pour du sur-mesure et ce client garde les consignes de son ancien modèle quand il en choisit un autre. C'est vrai aussi du socle, qui entre dans les 283 consignes, et des garde-fous. `tests/donnees/empreintes-consignes.json` tient la liste des consignes livrées, et `tests/test_lot11.py` échoue s'il en manque une.

`project-manager-senior` a été réécrit le 29.12.2026 : la source ne servait qu'un site web confié à des développeurs, le modèle sert maintenant toute entreprise.

`real-estate-buyer-seller` a été réécrit le 31.12.2026 : la source était écrite pour les États-Unis, le modèle sert maintenant dans tous les pays, sous deux garde-fous.

Trois modèles ont une règle adaptée le 31.12.2026, parce que le rédacteur des workflows écrivait des faits que personne n'avait donnés, ou suivait la règle sans le dire au destinataire. Les seuils de `sales-pipeline-analyst` sont ses repères, jamais une règle de l'entreprise. `marketing-livestream-commerce-coach` ne dit une offre exclusive au direct que si la personne le dit. `recruitment-specialist` dit au candidat à quoi sert une pièce demandée et demande son accord.

## Les garde-fous

**Sécurité** (`_securite.md`, les 12 agents de `security`) : la règle strictement défensive. Protéger, surveiller, détecter, auditer ce que l'entreprise possède ; jamais d'attaque d'un tiers, de logiciel malveillant ni de contournement ; une preuve d'exploitation devient la description de la faille, sa correction et un test sur le code de l'entreprise ; un test d'intrusion se commande à un prestataire. Cinq passent tels quels avec la règle. Sept sont adaptés, phrase par phrase dans le script (une phrase introuvable dans la source l'arrête) :

| Agent | Adaptation |
|---|---|
| `security-penetration-tester` | réécrit en *Penetration Test Coordinator* : cadrage, autorisation écrite, lecture du rapport, corrections, contre-test |
| `security-blockchain-security-auditor` | plus de code d'exploitation : scénario, correction et test de non-régression local |
| `security-threat-detection-engineer` | les détections se valident sur des journaux enregistrés, plus par des attaques simulées |
| `security-threat-intelligence-analyst` | plus de forums clandestins, d'échantillons de logiciels malveillants ni de balayage d'infrastructures tierces |
| `security-appsec-engineer` | ateliers sur des applications d'entraînement ; le test d'intrusion est commandé à un prestataire |
| `security-cloud-security-architect` | tests d'intrusion et red team commandés à un prestataire |
| `security-architect` | la preuve d'exploitation devient la description de l'abus possible |

**Santé** (`_sante.md`) : aucun avis médical, le 144 d'abord à tout signe d'urgence, le 145 pour une intoxication, les données de santé sensibles (nLPD). Sept modèles, refusés pour la zone `etats-unis` (`PAS_AUX_ETATS_UNIS`), où ces numéros seraient faux.

**Juridique** (`_juridique.md`) : aucun avis juridique, aucun délai calculé ; organiser, résumer, préparer les questions pour un avocat ; une échéance rend la demande urgente. Neuf modèles.

**Immobilier** (`_immobilier.md`) : hors de l'équipe, jamais l'adresse d'un bien qui n'est pas public ; jamais un prix ou une valeur que rien n'a donné ; chaque fait d'un texte retrouvé dans ses sources ; rien de ce qu'une partie a confié ne passe à l'autre. Un modèle, `real-estate-buyer-seller`.

## Ce qui reste

- Les agents de finance (`finance-investment-researcher`, `loan-officer-assistant`, `chief-financial-officer`...) restent sans garde-fou propre : décision de Julien, 21.11.2026.
- Le banc d'essai avec les vrais modèles n'existe pas sur `main` (il vient du lot 9.6) : le catalogue n'est vérifié que par les tests et l'essai de l'atelier.
- `GET /gabarits` rend 285 modèles avec leurs consignes entières (environ 2 Mo) : un filtre par catégorie pourra servir à la console.
