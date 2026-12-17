# Plan de Thomas, du 08.12.2026 à la bêta

Ce plan se déroule seul. Une boucle (`boucle.sh`) lance une session de Claude par tâche ; chaque session lit `CONSIGNE.md`, ce plan et le fichier d'état, fait une tâche, note où elle en est, puis s'arrête. La boucle en lance une autre, jusqu'à la fin du plan. Quand le crédit est épuisé, la boucle attend et reprend seule.

Le dépôt est public. Rien de ce qui suit n'y entre : le nom du fournisseur de connexions, celui d'un partenaire IA, un résultat d'essai de sécurité, une cible d'attaque, un secret. Les cibles des essais d'attaque sont dans `megga-securite/CIBLES.md`, que Thomas y range avant de lancer la boucle.

## Qui tient quoi

Thomas a tous les droits sur le dépôt, comme Julien : tout le code (`console/`, `clone/`, `atelier/`, la porte, le relais, le noyau), les routes, les fichiers des gestes et des workflows, les PR et les branches, la fusion et le déploiement. Aucune tâche ne s'arrête pour attendre Julien. Devant une décision que la toile ou le code ne tranche pas, la session décide, note sa décision et sa raison à la rubrique « Décisions prises » de l'état, et continue.

## Ce qu'une tâche rend

Le plan et la toile se lisent dans le dossier du plan, copie de la branche qui les porte ; ils ne sont pas fusionnés dans `main`. Chaque tâche a sa branche, partie de `origin/main` à jour, dans son propre worktree. Elle se termine par une PR, sauf mention contraire. Avant la PR : les essais du dossier touché passent, puis une relecture du code par un sous-agent neuf, à l'aveugle (il reçoit le diff et le but, jamais la conclusion attendue). Une relecture de sécurité s'ajoute, par un autre sous-agent neuf, dès que la tâche touche le sas, les droits, les secrets, l'argent ou les données des clients. Chaque constat est vérifié dans le code, puis corrigé. Une correction qui touche encore ces points repasse en relecture. Après la PR : attendre la CI, corriger ce qui casse.

Trois issues possibles, écrites dans l'état :
- `fusionnée` : CI verte, relectures faites, aucun constat ouvert. Jamais avec `--auto` : la session attend la CI verte, puis fusionne.
- `prête, attend Thomas` : une PR qui garde un constat ouvert ou un doute que la session ne peut pas lever seule.
- `bloquée` : avec la raison en une ligne, et ce qu'il faut pour reprendre.

Thomas est administrateur : lui et ses sessions poussent, fusionnent et déploient. Le déploiement passe par les flux du dépôt (`deployer-console.yml`, `deployer-clone.yml`, `deployer-site.yml`, `deployer.yml`), lancés depuis `main` avec la confirmation « Fusionne et déploie » ; jamais depuis la machine. Un déploiement qui coupe un service (le conteneur « remplacer » de la console, une migration du clone) se fait aux heures creuses, entre 22 h et 7 h, heure suisse, et regroupe ce qui a été fusionné depuis le précédent. Après chaque déploiement, la session rouvre les écrans touchés en ligne et note le résultat dans l'état ; un écran cassé se corrige ou se retire tout de suite.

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

**M1 à Mn. La migration**, après M0, un écran par PR, dans l'ordre de la rubrique « Ordre de migration » de l'état. Si la rubrique est vide, l'ordre par défaut prend toutes les planches de la toile, sans exception : d'abord les pièces du logiciel (`Rail`, `Main`, `A-valider`, `Journal`, `Marketplace`, `Recherche`, `Pastille`, `Nouveau`, puis leur montage dans `Logiciel` et `T-Logiciel`), ensuite les écrans de l'onboarding et de la connexion qui restent, ensuite les e-mails. La session écrit cet ordre dans l'état, puis migre. Une contradiction entre la toile et le code se tranche dans la tâche, selon la rubrique « Ce que Julien a déjà tranché » ci-dessous, et se note dans l'état. Pour chaque écran : les fichiers de `console/`, et ceux du clone quand l'écran en a besoin ; les composants existants avant d'en créer ; clair et Graphite ; ordinateur et téléphone quand la toile a les deux ; les règles de `console/` déjà en place (contours d'un point d'écran, couleurs pleines, bouton d'action à droite, aucune phrase explicative ajoutée). Une route du clone qui manque : la session l'écrit dans la même PR ou dans une PR d'avant, avec ses essais et une relecture de sécurité, et la déploie avec le clone. Avant la PR : relecture du code, puis une revue de finition par un sous-agent neuf qui compare l'écran rendu à la planche et rend PASS ou HOLD avec ses écarts. Fusion si la CI est verte et la revue PASS ; puis mise en ligne selon « Ce qu'une tâche rend ».

**N1. Le nettoyage**, la dernière tâche du bloc. Quand la toile est installée, il ne reste rien de ce qu'il y avait avant. Deux conditions, lues dans l'état : chaque écran de l'« Ordre de migration » a l'issue « fusionnée », et la rubrique « Mise en ligne vérifiée » porte une date. Sinon : bloquée, « attend la mise en ligne », et rien n'est supprimé. Les conditions remplies, la session retire de `console/` tout ce que les écrans de la toile ne servent plus : anciens écrans et leurs routes, composants, styles et variables (le rouge des anciens boutons compris), images, textes, essais de ces écrans, dépendances devenues inutiles. Chaque suppression a sa preuve, une recherche qui ne trouve plus aucun appel ; un doute, le fichier reste et il est noté. Après : build, essais et vérification des types verts, et chaque écran de la toile rouvert en local. La PR donne la liste de ce qui part, celle de ce qui reste avec la raison, et les routes du clone que plus rien n'appelle, retirées dans une PR suivante. Aucune donnée de client supprimée. Relecture du code et revue de finition, puis fusion et déploiement comme pour les autres écrans.

**Ce que Julien a déjà tranché** (issue #441 comprise) :
- Aucune liste d'attente, nulle part : MEGGA Agent est lancé directement.
- Connexion et création de compte avec Google, Microsoft et Apple, comme la toile ; la liaison automatique d'un compte existant ne se fait que pour Google.
- Les icônes système sont celles de Font Awesome 6 Solid (choix du 04.12.2026) ; Iconly Bulk et Phosphor sont abandonnés, et le commentaire de `icones.tsx` qui dit le contraire se corrige. Le dépôt étant public, il reçoit le fichier de mentions des jeux d'icônes qu'il utilise.
- La génération d'images vient plus tard : « Nouvel agent » se migre avec la photo et l'image de mascotte, sans le bouton « Générer », tant que la route n'existe pas.
- La pastille d'appel vient plus tard (17.12.2026) : la planche `Pastille` sort de l'« Ordre de migration » tant que l'appel n'existe pas dans le clone. Elle ne retient pas N1. L'appel aura son propre plan.
- Issue #457 (13.12.2026). Une carte d'application vit dans la bulle, comme la toile. Le bandeau d'avis suit la toile : un seul dans la conversation, après l'en-tête, par priorité (arrêté, incident, argent, hors ligne) ; « Hors ligne » reste sur les autres écrans du logiciel, jamais deux bandeaux à la fois. Le menu d'un message est celui de la toile, commun au Rail, à Main, au Journal et à À valider : Copier, Lire à voix haute, Télécharger, puis Transmettre et Retenir, puis Oublier en rouge ; au téléphone, l'appui long l'ouvre et `-webkit-touch-callout:none` arrive avec lui. Les intitulés de jour prennent l'année quand elle n'est pas l'année en cours. M4, M8, M9, M13, M16 et M21 se migrent comme la toile, selon cette rubrique ; le bouton Apple reste caché tant que les identifiants Apple ne sont pas posés sur le serveur.
- Pour le reste de l'issue #441 (parrainage, réponses préremplies, largeur au téléphone, six cases ou un champ pour le code, cadrage de l'avatar, fenêtre « Vous déconnecter ? », icône d'échec, conversation par agent, langue, accès au support, adresse préremplie), Thomas et la boucle décident : la toile d'abord, sauf si elle casse une règle de la console ou un parcours qui marche ; la décision et sa raison vont dans l'état.

### Bloc F, la fiabilité

**F1. Les migrations 18 à 23 prouvées.** Écrire un script qui, sur un clone d'essai, appelle GET /agents, /routines, /agents/1/documents, /trace, /agents/:id/conversation et POST /taches/choisir, et dit pour chacune si le schéma attendu répond. Le jouer en local ; sur un clone d'essai en ligne : bloquée, « session d'essai à fournir par Thomas ». Issue : prête, attend Thomas.

**F2. Une restauration réelle.** Écrire la procédure de retour à un instant donné du clone et la jouer sur le banc. Rendre le temps mesuré et ce qui manque. Issue : prête, attend Thomas.

**F3. Les alertes.** Proposer, dans une PR, les alertes pour une panne du relais, un plafond de dépense atteint et un conteneur qui ne dort pas. Aucune n'est branchée sur la production par la session. Issue : prête, attend Thomas.

**F4. Le job `noyau` de la CI.** Il dure 15 minutes. Le découper ou le mettre en cache sans retirer un essai. Issue : prête, attend Thomas.

## Avec un compte réel

Ces étapes demandent un compte réel : Thomas les lance lui-même, ou les donne à la boucle en les écrivant dans l'état : ouvrir le relais en mode essai pour un titulaire de test, rejouer W1 à W5 et les applications à clé sur de vrais comptes, passer Stripe en réel, les écrans de 26.8 quand ils sont dessinés, l'audit d'avant la bêta.

La mise en ligne des écrans migrés est faite par la boucle (voir « Ce qu'une tâche rend »). Après N1, la suppression des anciennes versions déployées est faite par Thomas.

## La fin

Quand chaque tâche a une issue, la session écrit `PLAN TERMINÉ` en première ligne de l'état, suivi du résumé : ce qui est fusionné, ce qui attend Thomas, ce qui est bloqué et pourquoi.
