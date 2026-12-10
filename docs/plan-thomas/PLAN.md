# Plan de Thomas, du 08.12.2026 à la bêta

Ce plan se déroule seul. Une boucle (`boucle.sh`) lance une session de Claude par tâche ; chaque session lit `CONSIGNE.md`, ce plan et le fichier d'état, fait une tâche, note où elle en est, puis s'arrête. La boucle en lance une autre, jusqu'à la fin du plan. Quand le crédit est épuisé, la boucle attend et reprend seule.

Le dépôt est public. Rien de ce qui suit n'y entre : le nom du fournisseur de connexions, celui d'un partenaire IA, un résultat d'essai de sécurité, une cible d'attaque, un secret. Les cibles des essais d'attaque sont dans `megga-securite/CIBLES.md`, que Thomas y range avant de lancer la boucle.

## Qui tient quoi

Thomas : le sas (`clone/src/titulaire/tiers.ts`, `moteur.ts` pour le filtre), la passerelle, le relais, la porte, le noyau Python, megga-securite, et les écrans de `console/` pour la migration.

Julien : `clone/commun/gestes.ts`, `clone/commun/workflows.ts`, `clone/src/titulaire/workflows.ts`, `atelier/gabarits/catalogue/_gestes.json` et `_workflows/`. Une tâche de ce plan qui demande d'y toucher s'arrête et le note dans l'état.

## Ce qu'une tâche rend

Le plan et la toile se lisent dans le dossier du plan, copie de la branche qui les porte ; ils ne sont pas fusionnés dans `main`. Chaque tâche a sa branche, partie de `origin/main` à jour, dans son propre worktree. Elle se termine par une PR, sauf mention contraire. Avant la PR : les essais du dossier touché passent, puis une relecture du code par un sous-agent neuf, à l'aveugle (il reçoit le diff et le but, jamais la conclusion attendue). Une relecture de sécurité s'ajoute, par un autre sous-agent neuf, dès que la tâche touche le sas, les droits, les secrets, l'argent ou les données des clients. Chaque constat est vérifié dans le code, puis corrigé. Une correction qui touche encore ces points repasse en relecture. Après la PR : attendre la CI, corriger ce qui casse.

Trois issues possibles, écrites dans l'état :
- `fusionnée` : CI verte, relectures faites, aucun constat ouvert. Jamais avec `--auto` : la session attend la CI verte, puis fusionne.
- `prête, attend Thomas` : une PR qui garde un constat ouvert ou un doute que la session ne peut pas lever seule.
- `bloquée` : avec la raison en une ligne, et ce qu'il faut pour reprendre.

Thomas est administrateur : lui et ses sessions poussent, fusionnent et déploient. Le déploiement passe par les flux du dépôt (`deployer-console.yml`, `deployer-clone.yml`, `deployer-site.yml`, `deployer.yml`), lancés depuis `main` avec la confirmation « Fusionne et déploie » ; jamais depuis la machine. Un déploiement qui coupe un service (le conteneur « remplacer » de la console, une migration du clone) se fait aux heures creuses, entre 22 h et 7 h, heure suisse, et regroupe ce qui a été fusionné depuis le précédent. Après chaque déploiement, la session rouvre les écrans touchés en ligne et note le résultat dans l'état ; un écran cassé se corrige ou se retire tout de suite. Aucune session ne touche une PR ou une branche de Julien.

## Les tâches, dans l'ordre

Une tâche bloquée ou en attente ne retient pas les suivantes, sauf si « après » la nomme.

### Bloc A, à finir d'abord

**A1. #408, les essais du noyau rendus stables.** Relecture du code à l'aveugle, corrections, CI verte trois fois de suite sur le job `noyau` (relancer le job). Issue : prête, attend Thomas.

**A2. #382, le client qui dort.** Écrire le protocole du banc pour l'arrêt réel par SIGTERM (étapes, ce qui est observé, critère de réussite) dans la PR. Le jouer si un banc local existe ; sinon bloquée, « banc à lancer par Thomas ». Issue : fusionnée puis déployée, ou prête, attend Thomas si le banc manque.

### Bloc S, la sécurité (dans megga-securite)

**S1. Les essais d'attaque du plan 26.** Lire `megga-securite/CIBLES.md`. Un essai par cible, contre le code de `origin/main` en local, sur les faux fournisseurs du dépôt. Aucun appel vers la production ni vers un compte réel. Rendre `megga-securite/FAILLES.md` : une ligne par faille confirmée (fichier, gravité, ce qu'elle permet), et une ligne par cible tenue. Rendre aussi `megga-securite/POUR-JULIEN.md` : la liste des failles à corriger, sans la méthode d'attaque. Rien de tout cela dans megga-agents. Issue : prête, attend Thomas (il relit et envoie).

**S2. L'avis sur 26.7 et la voie A**, après S1. La voie A : une lecture sûre peut suivre une autre lecture dans un workflow lancé par le titulaire, et l'identité du compte connecté ne compte pas comme un contenu lu. Écrire dans `megga-securite/AVIS-26-7.md` les conditions sous lesquelles elle tient, les essais qui le montrent, et ce qui reste refusé. C'est l'accord de Thomas : la session prépare, Thomas signe. Issue : prête, attend Thomas.

### Bloc G, le sas plus juste (megga-agents)

**G1. Les faux noms du filtre.** Le filtre des données personnelles prend des valeurs d'énumération pour des personnes (« Last Month », « Organic Search », « Last Fiscal Year »). Conséquence : une période QuickBooks ne peut pas partir seule, et les canaux Analytics arrivent masqués au modèle. Trouver une règle qui n'ouvre rien : par exemple, une valeur exemptée seulement si elle figure dans l'énumération déclarée par le schéma de l'outil appelé. Essais des deux côtés : les valeurs passent, un vrai nom glissé au même endroit reste masqué. Relecture de sécurité obligatoire. Issue : prête, attend Thomas.

**G2. Le détecteur de secrets dans `clone/commun/`.** `clone/relais/src/borne.ts` importe `clone/src/titulaire/secrets.ts`. Déplacer le détecteur dans `clone/commun/`, sans changer son comportement ; les essais existants passent sans retouche. Relecture de sécurité. Issue : prête, attend Thomas.

**G3. Trois suivis de sécurité**, une PR chacun. Ils sont décrits dans `megga-securite/CIBLES.md`, à la rubrique « Suivis ». Relecture de sécurité. Issue : prête, attend Thomas.

### Bloc M, le logiciel de la toile dans le code

La toile est dans `docs/maquettes/logiciel/` du dossier du plan (lire son `README.md`) ; elle n'est pas dans `origin/main`. Elle fait foi. Les textes visibles sont ceux de la toile, recopiés au signe près, jamais réécrits ; un texte qui manque dans la toile est noté dans l'état, pas inventé.

**M0. Le relevé.** Pour chaque planche des pages « Maquette », « Pièces », « Connexion » et « Onboarding », dire si l'écran existe dans `console/src/app/clone/` et ce qui diffère : structure, états, textes, routes du clone dont il a besoin. Rendre `RELEVE.md` à côté du fichier d'état (hors du dépôt), un tableau trié du plus petit écart au plus grand. Y joindre la liste de ce qui existe dans `console/src/app/clone/` sans planche dans la toile : elle sert au nettoyage (N1). Issue : rendu, sans PR.

**M1 à Mn. La migration**, après M0, un écran par PR, dans l'ordre écrit par Julien à la rubrique « Ordre de migration » de l'état. Si la rubrique est vide, Julien a choisi l'ordre par défaut : les écrans du relevé à un écart de 1, dans l'ordre du `RELEVE.md`, hors les écrans touchés par une contradiction entre la toile et le code (liste d'attente, boutons Google/Microsoft/Apple, réponses préremplies de l'onboarding, modèle d'Autonomie, place du parrainage), qui attendent Julien et se notent « attend Julien ». La session écrit cet ordre dans l'état, puis migre. Pour chaque écran : seulement des fichiers de `console/` ; les composants existants avant d'en créer ; clair et Graphite ; ordinateur et téléphone quand la toile a les deux ; les règles de `console/` déjà en place (contours d'un point d'écran, couleurs pleines, bouton d'action à droite, aucune phrase explicative ajoutée). Une route du clone qui manque : bloquée, « route à demander à Julien », avec sa forme attendue. Avant la PR : relecture du code, puis une revue de finition par un sous-agent neuf qui compare l'écran rendu à la planche et rend PASS ou HOLD avec ses écarts. Fusion si la PR ne touche que `console/`, CI verte, revue PASS ; puis mise en ligne selon « Ce qu'une tâche rend ».

**N1. Le nettoyage**, la dernière tâche du bloc. Quand la toile est installée, il ne reste rien de ce qu'il y avait avant. Deux conditions, lues dans l'état : chaque écran de l'« Ordre de migration » a l'issue « fusionnée », et la rubrique « Mise en ligne vérifiée » porte une date. Sinon : bloquée, « attend la mise en ligne », et rien n'est supprimé. Les conditions remplies, la session retire de `console/` tout ce que les écrans de la toile ne servent plus : anciens écrans et leurs routes, composants, styles et variables (le rouge des anciens boutons compris), images, textes, essais de ces écrans, dépendances devenues inutiles. Chaque suppression a sa preuve, une recherche qui ne trouve plus aucun appel ; un doute, le fichier reste et il est noté. Après : build, essais et vérification des types verts, et chaque écran de la toile rouvert en local. La PR donne la liste de ce qui part, celle de ce qui reste avec la raison, et les routes du clone que plus rien n'appelle (à retirer par Julien, hors de cette PR). Rien hors de `console/`, aucune donnée. Relecture du code et revue de finition, puis fusion et déploiement comme pour les autres écrans.

### Bloc F, la fiabilité

**F1. Les migrations 18 à 23 prouvées.** Écrire un script qui, sur un clone d'essai, appelle GET /agents, /routines, /agents/1/documents, /trace, /agents/:id/conversation et POST /taches/choisir, et dit pour chacune si le schéma attendu répond. Le jouer en local ; sur un clone d'essai en ligne : bloquée, « session d'essai à fournir par Thomas ». Issue : prête, attend Thomas.

**F2. Une restauration réelle.** Écrire la procédure de retour à un instant donné du clone et la jouer sur le banc. Rendre le temps mesuré et ce qui manque. Issue : prête, attend Thomas.

**F3. Les alertes.** Proposer, dans une PR, les alertes pour une panne du relais, un plafond de dépense atteint et un conteneur qui ne dort pas. Aucune n'est branchée sur la production par la session. Issue : prête, attend Thomas.

**F4. Le job `noyau` de la CI.** Il dure 15 minutes. Le découper ou le mettre en cache sans retirer un essai. Issue : prête, attend Thomas.

## Hors boucle, avec Julien

Ces étapes demandent une décision ou un compte réel ; la boucle ne les lance pas : ouvrir le relais en mode essai pour un titulaire de test, rejouer W1 à W5 et les applications à clé sur de vrais comptes, passer Stripe en réel, les écrans de 26.8 quand ils sont dessinés, l'audit d'avant la bêta.

La mise en ligne des écrans migrés est faite par la boucle (voir « Ce qu'une tâche rend »). Après N1, la suppression des anciennes versions déployées est faite par Thomas.

## La fin

Quand chaque tâche a une issue, la session écrit `PLAN TERMINÉ` en première ligne de l'état, suivi du résumé : ce qui est fusionné, ce qui attend Thomas, ce qui est bloqué et pourquoi.
