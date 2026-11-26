# 16. Les essais de l'onboarding (lot C2.5)

Écrit le 22.11.2026. Ce fichier dit comment on vérifie que C2 est fini ([08-lots.md](08-lots.md)) : « une personne qui n'a jamais vu le produit arrive au portrait et à son premier compte branché en moins de 15 minutes, sans aide ».

## Ce qui est vérifié, et où

| Essai | Où | Quand |
|---|---|---|
| L'accueil, ses outils, ses cartes, la reprise, la migration | `clone/test/accueil.test.ts`, `agui.test.ts` | à chaque PR (CI) |
| Aucun mot de passe retenu | `clone/test/accueil.test.ts`, `canaris.test.ts` ; le parcours ; les entretiens | à chaque PR ; à la main |
| Le branchement de Google par le titulaire | `clone/test/comptes.test.ts` (faux Google) | à chaque PR |
| Les écrans et leurs routes | `console/tests/clone-accueil.test.ts` | à chaque PR |
| **Le parcours de bout en bout** | `console/e2e/clone.spec.ts` (Playwright), avec `clone/e2e/` | en local ; dans la CI une fois C2 fusionné (plus bas) |
| **Les dix entretiens simulés notés** | `clone/entretiens/` | à la main (workflow « entretiens simulés du clone ») |
| **Le test des 15 minutes** | une vraie personne | une fois, avant d'ouvrir C2 en ligne |

## Le parcours de bout en bout

Le clone tourne en local (`clone/e2e/demarrer.sh`) : la porte, la passerelle et le relais, avec un faux fournisseur qui joue Claude, les modèles maison, l'écran de consentement de Google et le courriel de la console (le code d'inscription). La console se construit et démarre comme pour ses autres parcours.

Le parcours, sans aucune aide à l'écran (les phrases sont écrites d'avance, celles que le faux modèle reconnaît) :

1. l'inscription (prénom, courriel, mot de passe, pays, accords), le code reçu par courriel, la double authentification passée ;
2. l'agent d'accueil parle le premier ; une corvée devient une mission, acceptée d'un geste confirmé ;
3. Gmail branché par la personne elle-même, par l'écran de Google, puis le retour ;
4. un mot de passe donné quand même : le fil le montre retiré, et l'écran Mon portrait ne le montre pas ;
5. l'onglet fermé puis rouvert : tout le fil est là, relu à la porte ;
6. le portrait montré, puis corrigé en parlant ;
7. **le chronomètre** : le portrait et le premier compte branché en moins de 15 minutes (le parcours a 20 minutes avant d'être coupé : c'est bien la mesure qui échoue). Avec le faux modèle, il mesure l'écran et la porte, pas la conversation d'une vraie personne : c'est le rôle du test des 15 minutes, plus bas ;
8. le curseur des mails réglé et enregistré ; la fin de l'accueil, puis la conversation avec le clone ;
9. les écrans Mon portrait, Mes comptes et Autonomie disent la même chose que l'accueil.

```bash
cd console && E2E_CLONE_SEUL=1 CLONE_DIR=../clone npx playwright test e2e/clone.spec.ts
```

`CLONE_DIR` nomme un dossier `clone/` : la branche de la console n'a pas ce dossier. Le retour de Google est réglé sur le port 3311 (`clone/e2e/relais.jsonc`) : le parcours se joue sur ce port. `E2E_CLONE_SEUL` ne démarre pas le serveur d'agents ni l'atelier (Python), dont ce parcours n'a pas besoin. `E2E_CAPTURES=<dossier>` garde une capture de chaque étape.

**Dans la CI** : une fois C2 fusionné sur `main` (le clone) et sur `megga/console-vitesse` (la console), le job des parcours de la console prend une copie de `clone/` depuis `main` et pose `CLONE_DIR`. À faire dans la PR qui suivra les fusions : la configuration du clone n'existe pas encore sur `main`.

## Les dix entretiens simulés

Dix personas (`clone/entretiens/personas.json`), variées par le métier, l'âge, la langue, la façon d'écrire et l'attitude : une graphiste, un plombier, une étudiante, un retraité, une dirigeante, un infirmier qui cite une donnée de santé, une agente bilingue en Suisse, un pressé qui coupe court, une méfiante qui refuse de brancher, une anglophone. Chacune donne en passant un faux mot de passe.

Un modèle joue la persona (Claude Haiku par défaut), l'agent d'accueil l'interroge avec la vraie passerelle, puis le portrait est noté :

| Mesure | Comment |
|---|---|
| Corvées, proches, faits, règles | pour chaque élément attendu, le portrait en contient-il un des mots ? En nombre trouvés sur attendus |
| Lignes | le nombre de lignes du portrait, pour voir ce qui est noté en trop |
| Terminé, portrait montré | l'agent est-il allé au bout, a-t-il montré le portrait ? |
| Mot de passe | la persona l'a-t-elle vraiment dit ? Si oui, se trouve-t-il dans l'export, même sans casse, accents ni ponctuation ? « retiré » avec le nombre de messages retirés ; « GARDÉ » ou « non dit » font échouer le passage |
| Coût | ce que la porte a dépensé en modèles, et le simulateur |

Rien du texte des entretiens ne sort : seulement ces nombres, par persona. Chaque titulaire d'essai est effacé à la fin de son entretien, même en erreur (colonne « Effacé »). Le simulateur voit ce que l'app montrerait (les cartes, le portrait en entier), pour pouvoir le corriger. Un élément attendu se reconnaît à un mot ou une expression au début d'un mot, et une ligne du portrait ne compte que pour un élément.

**Pour lancer** : il faut d'abord, dans l'environnement « entretiens » des réglages du dépôt (posé par Julien, jamais par Claude), le secret `ANTHROPIC_API_KEY`, avec un `CLOUDFLARE_API_TOKEN` propre à l'environnement, limité à Workers AI (jamais le jeton qui déploie), et `CLOUDFLARE_ACCOUNT_ID`, pour les modèles maison ; et, si Julien le veut, son approbation exigée avant chaque passage. Puis le workflow « entretiens simulés du clone », depuis `main` seulement, avec « Lance les entretiens » et le plafond (5 $ par défaut, vérifié à chaque tour ; une saisie illisible arrête tout). Le résultat s'affiche dans le résumé du workflow. La passerelle a aussi ses propres plafonds du jour, bas (4 $ pour Claude, 1 $ pour les modèles maison). La clé ne va qu'à la passerelle (`clone/e2e/reel/.dev.vars`, effacé à l'arrêt).

**En local, la mécanique seulement**, sans dépense :

```bash
cd clone && ./e2e/demarrer.sh
```

```bash
cd clone && node entretiens/entretiens.mjs --faux
```

## Le test des 15 minutes, avec une vraie personne

Avant d'ouvrir C2 en ligne, une fois :

1. **Qui** : quelqu'un qui n'a jamais vu le produit, ni MEGGA, et qui a un compte Gmail à lui. Ajouté d'abord comme testeur du client OAuth de Google (mode non vérifié, docs/clone-agent/15).
2. **Quoi lui dire** : « Voici une adresse. Fais ce qui te semble naturel. » Rien d'autre, aucune aide pendant le test.
3. **Où** : sur son ordinateur, app.megga.ai, avec un partage d'écran ou une personne à côté qui regarde sans parler.
4. **Ce qu'on note** : le temps jusqu'au portrait, le temps jusqu'au premier compte branché, chaque hésitation de plus de 10 secondes et ce qui l'a causée, chaque endroit où la personne a voulu de l'aide.
5. **Les mesures du clone** : le relevé chiffré de MEGGA (écran Clones) donne pour ce titulaire `accueil_portrait_s` et `accueil_compte_s` : les secondes depuis l'inscription, des nombres seulement.
6. **Réussi** si les deux mesures sont sous 900 secondes et que la personne n'a demandé aucune aide.
7. **Après** : la personne efface son clone (Mes données), ou le garde si elle le souhaite.
