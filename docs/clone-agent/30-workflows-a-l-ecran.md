# 30. Les workflows à l'écran

Lot 2 du cadrage « Le clone dans les workflows » (PR 730), fait le 29.12.2026 à la demande de Thomas. Avant lui, aucun écran ne disait ce qu'un agent sait mener d'un bout à l'autre, ni ce que cela coûte. Et quand un lancement préparait dix messages, il fallait les valider un par un.

Le mot « workflow » reste dans le code et dans ces documents. L'écran dit « Ce qu'il sait faire » (`docs/VOIX.md`).

## Sur la fiche d'un agent

« Ce qu'il sait faire » donne un titre, une phrase et un prix en crédits. Le clone montre tout ce qu'il peut lancer ; un autre agent, ce que son métier et ses droits permettent. Un agent à la spécialité libre n'a pas cette partie.

Un clic ouvre sa conversation et pose le début de la demande dans la saisie (« Fixer un rendez-vous : »). La personne la complète et l'envoie. Un clic sur la fiche ne lance rien et ne coûte rien. Une demande laissée telle quelle est remplacée par la suivante ; un message en cours reste seul dans la saisie, et l'écran le dit.

La liste vient du moteur, par la même fonction que l'outil qui lance (`offertsA`, `clone/src/titulaire/workflows.ts`) : l'écran ne peut pas montrer un workflow que l'agent refuserait de lancer. Ce qui demande une application à connecter est à part, replié, avec la sorte d'application à connecter (« votre CRM »). Ce qui demande une application fermée par MEGGA, ou interdite par le niveau Strict, n'y est pas : tant que les applications tierces sont fermées en production, il reste les neuf workflows sans application.

Le prix est celui que le moteur réserve : 1 crédit pour la demande, 2 par rédaction ou extraction. « Jusqu'à » précède le prix quand le workflow parcourt une liste ou choisit une branche : il peut coûter moins.

## Dans « À valider »

Quand au moins deux cartes viennent d'un même lancement et peuvent partir ensemble, un bandeau porte le titre du lancement et le bouton « Tout valider » ; deux lancements du même travail sont numérotés. Il ne s'allume qu'une fois chaque carte ouverte, et jamais pendant une correction.

Le moteur décide quelles cartes en font partie (`lancementsEnGroupe`, `instance.ts`), avec les règles du geste (`workflowEnGroupe`, choix de Julien du 07.12.2026). Restent un par un : un engagement, un destinataire inconnu, un mail avec pièces jointes, un lien jamais donné, un doute de cohérence, une action d'un domaine passé en observation, et tout workflow qui lit une application tierce. Rien n'est proposé en groupe pendant une pause. Au clic, chaque carte est revue ; celles qui ne passent plus restent dans la file, et l'écran dit combien sont parties.

## Où

| Quoi | Où |
|---|---|
| La liste et ses prix | `GET /agents/:id/workflows` (`clone/src/index.ts`), `savoirFaire` (`workflows.ts`), `savoirFaireDe` (`agents.ts`) |
| Le lancement d'une carte | `lancement` dans `GET /a-valider` |
| Les mots | `console/src/lib/clone-savoir-faire.ts`. Un workflow ajouté sans ses mots fait échouer `console/tests/clone-savoir-faire.test.ts` |
| La fiche | `console/src/components/clone/savoir-faire.tsx` |
| Le bouton | `console/src/app/clone/(logiciel)/a-valider/ecran.tsx`, geste `lancement` de `/api/clone/a-valider` |

## Décidé le 29.12.2026

Thomas a demandé d'avancer sans attendre. Il peut revenir sur chaque point, et les textes restent à relire par Julien.

- Le clic écrit le début de la demande, il ne lance pas. La personne doit donner ses informations (à qui, pour quand), et un lancement coûte des crédits.
- Les quatre premiers sont visibles, le reste derrière « Tout voir » : la fiche garde sa taille.
- Le prix au plus haut est affiché, pas une moyenne : personne n'est surpris par sa consommation.
