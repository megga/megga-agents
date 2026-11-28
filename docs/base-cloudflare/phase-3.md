# Phase 3 : la fiabilité et l'exploitation, compte rendu

28.11.2026. Plan : [README.md](README.md), sections 5.9 à 5.12 et 7. Prompt : [prompt.md](prompt.md). Déroulés : [deroules.md](deroules.md). Rien n'est déployé ni fusionné. Neon n'est pas touché, Four Seasons Properties non plus.

**État : construite et essayée sur ce poste ; les critères de sortie qui demandent la vraie plateforme attendent Julien** (section 4) : le client des exercices est une cellule de `megga-agents`, qui demande les PR 254 et 255 fusionnées et déployées, et les seaux des exports, leurs verrous et leurs règles de cycle de vie demandent son accord.

## 1. Ce qui est fait

| Fichier | Rôle |
|---|---|
| `porte/src/recopie.js` | les lignées et leur historique (devenue courante, fermée, abandonnée, supprimée) ; la restauration (une lignée neuve jamais donnée, le service « restauration » avec la source en lecture seule, le compte rendu, la bascule vérifiée contre le témoin, l'abandon) ; un instant cherché dans la lignée qui était la courante ; les lignées à supprimer ; `PROTOCOLE` 2 |
| `porte/src/agent.js` | la restauration menée par l'alarme sous le gel (lancer le service, le suivre, conclure, dégeler) ; l'effacement d'une personne (le registre d'abord) ; l'export du jour et le mensuel ; la suppression des lignées abandonnées ; les alertes de la base ; le passage d'une cellule sans base Neon à l'option B ; le journal des actions |
| `porte/src/effacements.js` | le registre d'effacements : une empreinte HMAC-SHA256 par personne, la clé dans l'objet |
| `porte/src/reserve.js` | `/_effacements` et `/_restauration`, avec le secret du bail |
| `porte/src/index.js` | les routes `…/base/activer`, `restaurer`, `effacer`, `exporter`, `exports[/<clé>]` (la liste, ou l'en-tête seul) |
| `porte/src/alertes.js`, `porte/src/releves.js` | les seuils de 2.2 (`alertesDeLaBase`) ; les SLI de la base dans le relevé chiffré, rangés dans les chiffres du jour |
| `porte/wrangler.jsonc` | les liaisons `EXPORTS_EU` et `EXPORTS_US` ; la variable `SAUVEGARDES_CLE_PUBLIQUE` (vide : aucun export) |
| `noyau/sauvegarde.py` | l'export chiffré par enveloppe, envoyé par l'entrée des exports (en un envoi ou en parties) ; la restauration depuis un export ; la ligne de commande du poste qui garde la clé privée (`cles`, `cle-donnees`, `dechiffrer`) |
| `noyau/effacement.py` | l'effacement d'une personne dans toutes les tables, en une transaction ; le rejeu du registre |
| `noyau/amorce.py` | le rejeu du registre avant Litestream ; le service « restauration » (instant donné ou export, recopie dans la lignée neuve, compte rendu) ; la durée de restauration transmise au noyau ; une panique de Litestream journalisée |
| `noyau/base_locale.py` | l'écart de recopie en secondes ; `confirmer` (une écriture critique) ; les SLI du jour en mémoire |
| `noyau/app.py`, `noyau/autour.py` | `/interne/effacer`, `/interne/exporter` ; l'échantillonnage de l'écart et le retard de la boucle ; la base dans le relevé |
| `noyau/stockage.py` | l'export dans un flux déjà ouvert (rien en clair sur le disque) ; le relevé du jour des attentes du verrou |
| `atelier/routes_stripe.py` | un événement de Stripe acquitté après la recopie confirmée |
| `tests/test_effacement.py`, `tests/test_sauvegarde.py`, `tests/test_exercices.py`, `porte/test/restauration.test.js` | les essais de la phase (section 2) |
| `porte/test/outils/serveur-reserve.js`, `tests/test_amorce.py` | le harnais local : la restauration, le registre, l'entrée des exports ; chaque démarrage dans son groupe de processus |
| `banc/scenario_phase3.py`, `banc/src/*`, `banc/wrangler.jsonc`, `banc/mesure_fenetre.py` | les exercices sur le banc ; la mesure accélérée de la fenêtre |
| `docs/base-cloudflare/deroules.md` | les déroulés : seaux, verrous et cycle de vie ; la clé des sauvegardes ; le client des exercices ; restaurer ; effacer ; disque plein ; conteneur périmé ; retour arrière ; exercices mensuels |
| `docs/base-cloudflare/README.md` | 2.3, 5.4, 5.5, 5.9 à 5.12 ; ADR-012 à 016 ; R6, R15, R20, R24 modifiés, R28 à R34 nouveaux ; questions 7 et 10 |

Commits sur `megga/base-phase-3-455746` (base : `megga/base-phase-2-1daff2`, PR 255) : `a6cece8` (le code), `5450e9e` (les exercices, le banc, les déroulés, les ADR), et ceux des relectures (section 5).

## 2. Mesuré

Lieu, sauf mention : le Mac de développement (Apple M, macOS), Python 3.12.13, Node 26.13.0, Litestream 0.5.18 (`litestream-0.5.18-darwin-arm64.tar.gz`, SHA-256 `6d3e0875e5416628ef3d274e8f7bb0ecc2a19cbbe76b9ba43efe9901d82a5c84`, vérifié avant emploi), Postgres 17 local (Docker). Date : 28.11.2026.

(à compléter)
