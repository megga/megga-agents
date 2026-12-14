# Pipedrive P1 : ce qu'il reste à corriger

Note de reprise du 13.12.2026, après la deuxième relecture de la PR megga/megga-agents#473.

## Où en est la PR

- Branche `megga/pipedrive-tania`, worktree `~/megga-agents/.claude/worktrees/pipedrive-tania`.
- Dernier commit relu : 9b4a10c0. Tout est poussé, arbre propre.
- `npm test` dans `clone/` : 2149 essais vitest et 49 node:test, tous verts. CI verte.
- Conception : `docs/superpowers/specs/2026-12-13-pipedrive-design.md`. Plan : `docs/superpowers/plans/2026-12-13-pipedrive-p1.md`.
- Ni fusion ni déploiement sans l'accord de Julien. La voie des applications à clé reste fermée en production (`APPLICATIONS_CLE: "ferme"`, `clone/wrangler.jsonc`).

Deux relectures (code et sécurité) ne trouvent aucun bloquant : aucune écriture ne part sans proposition, et ni un contenu reçu, ni une routine, ni le modèle seul ne choisissent le CRM. Les points ci-dessous font échouer une tâche après coup ou laissent une porte pour plus tard. Les points 1, 2 et 9 sont vérifiés dans le code ; les autres sont rapportés par les relectures, à vérifier avant de corriger.

## Décision attendue de Julien

Les noms d'une personne créée (`create_person`, `first_name` et `last_name`) partent dans le CRM sans contrôle de texte. Dans `repondre-prospect`, ils viennent d'une extraction faite sur le mail du prospect (« lus » `prenom` et `nom`) : l'expéditeur peut y glisser un lien, une balise, des caractères invisibles ou de sens d'écriture (U+202E). HubSpot a la même faille depuis W3.

- Correction minimale, dans l'action Pipedrive (`clone/applications/sources/pipedrive/src/actions.ts`) : retirer les invisibles (`sansInvisibles`), refuser une balise, borner chaque nom.
- Correction complète : mettre les noms en « ligne » dans les écritures contrôlées, pour Pipedrive et HubSpot. Elle demande d'accepter une valeur lue vers un texte contrôlé dans `lireGeste` (`clone/commun/gestes.ts`, vers 1226-1229), refusé aujourd'hui.

Dans les deux cas, corriger le commentaire faux « sans texte libre (créer une personne) » dans `clone/commun/ecritures.ts` (lignes 12-13) et `clone/commun/gestes.ts` (vers 1218-1220).

## À corriger

1. **Le contrôle au lancement ignore l'application qui servira.** `ecrituresValides` (`clone/src/titulaire/workflows.ts`, vers 534) accepte un champ dès qu'une application du geste l'accepte. HubSpot accepte tout, donc un sujet de tâche que Pipedrive refuse (une balise, un domaine non tapé) n'est arrêté qu'au sas, après que la relance de `relancer-prospect` a été rédigée, payée et envoyée ; la tâche n'est jamais proposée. Passer aux contrôles anticipés l'application connue au lancement (la seule branchée, ou `Etat.application`). `identifiantsValides` (vers 424), `cellulesValides` (vers 473) et le contrôle vers 584 ont le même angle mort.
2. **Une échéance vide ou fausse est proposée.** `due_date` manque dans `REQUIS` (`clone/commun/ecritures.ts`, vers 253) : une tâche sans date est proposée, puis échoue après le « oui ». Le jour converti n'est pas relu : `jourDuTitulaire` rend « 1-01-01 » pour `0000-01-01T00:00Z` et « 10000-01-02 » pour `9999-12-31T23:59-23:59`. Ajouter `due_date` à `REQUIS` et relire `jourVrai` après la conversion (vers 462). La doc 27 dit que null et une chaîne vide passent : faux pour cette action, à corriger.
3. **Le CRM peut changer pendant une pause.** `lancer` (`workflows.ts`, vers 318-338) ne pose `etat.application` que si le titulaire nomme une application. Avec un seul CRM branché au lancement, rien n'est gardé : si Pipedrive est retiré et HubSpot branché pendant l'attente d'un « oui », la tâche part dans HubSpot. Garder l'application unique dans `etat.application` quand toutes les listes `branchees` la désignent ; le pont échoue alors en `pont_non_connectee`. Même cause : un CRM dont les outils sont en pause (`utilisable` faux dans `candidatesDe`) ne compte pas au lancement.
4. **Une panne de la recherche est dite « incertaine ».** Si le GET de recherche qui précède `create_person` rend 500, 502, 504 ou dépasse le délai, le moteur (`clone/applications/src/moteur.ts`, vers 512) lève « incertain » alors que le POST n'est jamais parti. Rendre une erreur nette quand la lecture échoue. Voisin : si la recherche rend un JSON 2xx d'une autre forme, `liste(undefined)` donne `[]` et la personne est créée ; exiger la forme attendue.
5. **Le refus « plusieurs » ne va pas aux routines.** `repondre-prospect` reste offert aux routines ; avec deux CRM, le modèle lit « ask the user which one to use » sans personne à qui demander (`workflows.ts`, vers 333-338 et 2267). Adapter le texte quand le lancement ne vient pas du titulaire. Retirer aussi les espaces autour du nom avant de comparer, et séparer « non branchée » de « pas tapée » dans le refus « application ».
6. **La table ouvre une application par absence.** `lireGeste` (`gestes.ts`, vers 1223) ne ferme une application de `ECRITURES_CONTROLEES` que si elle déclare `actionsSansTexte`. Une application ajoutée sans la liste part ouverte sans qu'un essai casse, et un geste `lire` vers `create_person` est accepté au chargement. Remplacer par une liste explicite (par exemple `ecrituresOuvertes: ["create_person"]`), et refuser un geste `lire` vers une écriture.
7. **Une correspondance peut poser `application` depuis l'entrée.** `choixAuLancement` (`clone/commun/workflows.ts`, vers 249-254) rend faux si un graphe pose `application` par `initData` : le pont revient à la règle de W1, sans le contrôle de ce que le titulaire a tapé. Aucune correspondance ne le fait aujourd'hui (24 constantes). Refuser ce cas au chargement.
8. **Deux essais acceptent trop.** `clone/test/workflows-w3.test.ts` (vers 92) et `workflows-w5.test.ts` (vers 150) acceptent toute application à clé sans version. Stripe est à clé mais passe par le fournisseur de connexions : il pourrait perdre sa version sans que l'essai le voie. N'accepter que les applications à clé dont l'intégration est écrite ou chargée ici.
9. **Le message du 429 promet trop.** `clone/applications/sources/pipedrive/src/client.ts` (vers 31) dit que le blocage dure jusqu'à minuit ; la doc de Pipedrive dit que le budget du jour se remet à minuit, pas le 403 de Cloudflare. Retirer cette promesse. Voisin : `list_deals` avale un 429 sur les étapes (`actions.ts`, vers 90) ; le dire au modèle.
10. **La PR doit dire ce que deviennent les workflows en pause.** Les quatre workflows CRM changent de version (v2, v3 pour `revue-pipeline`) : ceux en pause sous l'ancienne échoueront à la reprise (`workflows.ts`, vers 2099). L'écrire dans la PR.

Latent, à noter seulement : `Etat.application` vaut pour tous les gestes d'un workflow ; un futur workflow qui mêlerait deux familles de gestes ne pourrait pas être lancé avec un nom.

## À confirmer avec un vrai jeton Pipedrive, avant l'ouverture

- L'hôte `api.pipedrive.com` (la doc donne `{entreprise}.pipedrive.com`) et l'en-tête `x-api-token` sur `/v1/users/me`.
- La forme du jeton (40 caractères en minuscules et chiffres ?), puis fermer la forme dans `clone/commun/applications.ts`.
- La forme réelle des 402 et des 403, la casse dans la recherche `exact_match`, `limit=500` sur `/api/v2/stages`, le rendu HTML des notes et des noms.

## Méthode

- Commandes depuis `clone/` : `npm run typecheck`, `npm run construire-applications`, essais ciblés (`applications-cle`, `workflows-pipedrive`, `workflows-w2`, `w3`, `w5`, `w6`, `w11`), puis `npm test`.
- Un essai qui échoue avant chaque correction. Aucun essai assoupli sans raison écrite.
- Commits en français, nouveaux commits seulement : la branche est publique, rien ne se réécrit.
- Rien de propre à un titulaire dans le code commun ni dans les docs.
- Après les corrections : une troisième relecture du code et de sécurité, à l'aveugle, sur accord de Julien.
