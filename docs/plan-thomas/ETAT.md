PLAN TERMINÉ

18.12.2026, écrit sur demande de Julien. Fusionnées et en ligne : A1 (#408), A2 (#382), G1 (#410), G2 (#411), G3 (#414), F4 (#418), la migration des écrans de la toile et des e-mails (dernière PR #626), N1 (#620, #628, #630), puis la page introuvable du logiciel pour les anciennes adresses (#634). M0 est rendu (`RELEVE-N1.md`). La suppression des anciennes versions déployées est finie (voir « À savoir pour la suite »).

Attendent Thomas, qui a arrêté : ses tâches passent à Julien. S1 et S2 se jouent dans le dépôt privé `megga-securite`. F1 demande un clone d'essai en ligne. F2 se joue sur le banc de la porte (`megga-agents-banc`, toujours là ; la console du banc est supprimée). F3 n'est pas commencée. Aucune tâche n'est bloquée.

Hors du plan, laissés ouverts : la pastille d'appel attend l'appel du clone ; le parrainage garde son écran tant que les e-mails du clone y mènent ; les restes de l'admin vont à la toile Console MEGGA ; la page Gmail « Mails envoyés / Mails reçus » n'a pas de planche ; les coches de `Confirmer` et de l'inscription sont encore en lucide.

# État du plan de Thomas

Repris par Julien le 18.12.2026 : Thomas a arrêté, et son fichier d'état est resté sur sa machine. Ce fichier le remplace, dans le dossier du plan.

## Ordre de migration (rempli par Thomas ou Julien)

L'ordre par défaut de `PLAN.md`. La planche `Pastille` en sort tant que l'appel n'existe pas dans le clone (17.12.2026).

## Mise en ligne vérifiée (rempli par la boucle, Thomas ou Julien)

18.12.2026, décidé par Julien. Déployés depuis `main` 70955dd4 : le site à 12 h 50, la porte à 12 h 50, la console à 12 h 53 (image remplacée), le clone à 12 h 59, tous réussis. Vérifié après : console.megga.ai et app.megga.ai répondent, le logo des e-mails servi en ligne est le nouveau (249 × 54, transparent), un e-mail d'essai rendu par la porte en ligne est arrivé au format de la toile (18.12 à 03 h 07).

## Tâches

| Tâche | Issue | Branche | PR | Note |
|---|---|---|---|---|
| A1 | fusionnée | | megga/megga-agents#408 | |
| A2 | fusionnée | | megga/megga-agents#382 | |
| S1 | attend Thomas | | | megga-securite |
| S2 | attend Thomas | | | après S1 |
| G1 | fusionnée | | megga/megga-agents#410 | une valeur fixe d'une liste déclarée n'est plus prise pour un nom |
| G2 | fusionnée | | megga/megga-agents#411 | le détecteur dans `clone/commun/secrets.ts` (09.12.2026) |
| G3 | fusionnée | | megga/megga-agents#414 | 18.12.2026 (2731a216), deux relectures ; clone déployé le même jour ; les listes enum des outils tiers dans une PR à part |
| M0 | rendu | | | `RELEVE-N1.md` |
| N1 | fusionnée | | megga/megga-agents#620, #628, #630 | #620 et #628 fusionnées et en ligne le 18.12.2026 (console sur `main` fe79ac9) ; #630 retire les trois routes du clone sans appelant (`POST /accueil/agui`, `POST /messages/agui`, `GET /connexions`), fusionnée et clone déployé le 18.12.2026 (`main` 189f876) ; les 22 autres routes de la #628 gardent un appelant ou attendent Julien (`POST /regles/:id`, `POST /a-valider/workflow`, `POST /apprentissage/observations`) ; le parrainage reste |
| F1 | attend Thomas | | | clone d'essai en ligne |
| F2 | attend Thomas | | | banc |
| F3 | attend Thomas | | | |
| F4 | fusionnée | | megga/megga-agents#418 | `noyau` en quatre tranches parallèles |

Les écrans de la toile et les e-mails sont fusionnés et en ligne (dernière PR : megga/megga-agents#626).

## En cours

Aucune tâche.

## Décisions prises

- 17.12.2026 : la pastille d'appel attend l'appel, hors de l'ordre de migration.
- 18.12.2026 : Julien finit lui-même G3 et N1, en parallèle ; ils ne touchent aucun fichier en commun.

## À savoir pour la suite

Suppression des anciennes versions déployées, commencée le 18.12.2026 (décidé par Julien). Les versions de Workers ne se suppriment pas : Cloudflare garde les 100 dernières et efface seul les plus vieilles de 30 jours. Ce qui s'accumule, ce sont les images de conteneurs, une par « remplacer ». Console : 87 images retirées du registre, restent `743913ab` (en service, `47f1d22`) et les trois d'avant (`43abba98`, `56752047`, `025172fa`). Porte et atelier (même image pour les trois applications) : 267 images retirées, restent `315b4274` (en service) et `a017d95b`, `d7b81fe3`, `29fc1b82`, dans `megga-agents-agenteurope`, `-agentetatsunis` et `-atelier`. Console du banc supprimée sur décision de Julien : le Worker `megga-console-banc`, son application de conteneurs et ses 3 images ; le seau `megga-agents-banc`, partagé, reste, et `wrangler.banc.jsonc` avec `banc/scenario_phase6.mjs` peuvent la redéployer. Les 6 images orphelines `megga-care-luxurycares-*` (aucune application ne les servait) supprimées sur décision de Julien. La beta du clone de Thomas supprimée sur décision de Julien : les Workers `megga-clone-beta` (clone-beta.megga.ai), `megga-clone-passerelle-beta`, `megga-clone-relais-beta` et la D1 `megga-clone-annuaire-beta` (0 titulaire, 0 tranche). En dehors de cette D1 vide, aucune base D1, R2 ou KV n'est touchée. La suppression des anciennes versions déployées est finie.
