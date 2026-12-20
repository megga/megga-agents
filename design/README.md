# Design système MEGGA : les variables

`tokens.json` porte les variables du fichier Figma du design système (EoXVImQ5m0JpTF9Eb5wXBI), au format DTCG : mêmes noms, mêmes valeurs, mêmes trois niveaux. `generer.mjs` en tire `console/src/design/variables.css`, `console/src/design/mouvement.json` et `console/src/design/propositions.json`.

```bash
node design/generer.mjs
```

Le CSS généré ne se modifie jamais à la main. `console/tests/design-variables.test.ts` échoue s'il diffère de ce que donne le générateur, et vérifie les alias, les deux modes, l'absence de transparence et les contrastes.

## Les trois niveaux

| Niveau | Contenu | Nom CSS |
|---|---|---|
| `primitives` | les valeurs brutes, un seul mode | `--ds-p-<groupe>-<nom>` pour une couleur (`--ds-p-gris-f1f1f1`, `--ds-p-blanc`) ; `--ds-espace-<n>`, `--ds-police-<n>` (tailles de texte), `--ds-icone-<n>`, `--ds-rayon-<n>`, `--ds-rayon-plein`, `--ds-taille-<n>`, `--ds-duree-<n>` (en ms) ; les courbes `--ds-ease-<nom>` (`--ds-ease-out`, `--ds-ease-in-out`, `--ds-ease-survol`, et celles du site : `--ds-ease-ressort`, `--ds-ease-douce`…) |
| `roles` | ce que l'écran emploie, en alias des primitives, deux modes | le nom de `$extensions["com.megga.css"]` (tableau plus bas) |
| `composants` | les mesures des pièces, en alias des primitives, et le mouvement (plus bas) | `--ds-<groupe>-<nom>` (`--ds-bouton-hauteur`, `--ds-liste-hauteur-390`) ; `bouton/texte` devient `--ds-bouton-police`, `--ds-bouton-texte` étant le bleu du texte |

S'y ajoutent les `styles` de Figma : 14 styles de texte (`$type: typography`), écrits en classes `.ds-titre-56`, `.ds-corps-15-lache`…, et 3 dégradés (`$type: gradient`, angle dans `$extensions["com.megga.angle"]`) : `--ds-rose`, `--ds-eau`, `--ds-lilas`.

Rôles et composants sont des alias (`{primitives.gris.F1F1F1}`) et s'écrivent `var(--ds-p-…)` : aucune valeur recopiée. Un alias qui ne vise pas une primitive, qui traverse une valeur ou dont la cible n'a pas le type attendu arrête le générateur avec un message.

## Les modes

Clair et Graphite sont deux modes des mêmes rôles. `$value` porte l'alias du clair ; `$extensions["com.megga.modes"]` porte les deux :

```json
"page": { "$type": "color", "$value": "{primitives.gris.F1F1F1}",
  "$extensions": { "com.megga.modes": { "clair": "{primitives.gris.F1F1F1}", "graphite": "{primitives.graphite.121416}" } } }
```

Rien ne s'applique sans attribut. `[data-ds]` porte les primitives, les composants et les dégradés ; `[data-ds="clair"]` et `[data-ds="graphite"]` portent les rôles de chaque mode. Seule la page de référence l'importe : chaque lot s'y raccorde quand il passe au design système.

Un jeton absent de Figma porte `$extensions["com.megga.statut"] = "proposé"` et le dit dans sa description ; le CSS le marque `/* proposé */`. Quand seule la valeur d'un mode est à trancher, le statut se pose par mode : `{"graphite": "proposé"}` (c'est le cas de `fond/selection` et de `texte/lien-action`, dont le Clair vient de la pré-production). Le CSS ne marque alors que le bloc de ce mode. `propose(jeton, mode)` dans `generer.mjs` dit si une valeur l'est ; `propositions.json` en donne la liste par variable CSS et par mode, et la page de référence pose ses étiquettes « proposé » d'après elle.

`--ds-voile` (le voile plein des fenêtres, proposé dans les deux modes) et `--ds-sur-degrade` (logo et titre posés sur les dégradés, l'encre dans les deux modes, à ajouter dans Figma) sont venus avec la page de référence.

Les styles de texte écrivent `font-family: var(--ds-famille, Poppins, system-ui, sans-serif)` : next/font donne à la police un nom haché, la page qui charge Poppins pose donc `--ds-famille` sur son conteneur.

La page de référence, qui montre tout cela en Clair et en Graphite, est `console/src/app/interne/design-systeme/` (en local seulement : le Worker refuse `/interne/` venu d'Internet ; en production, la page répond 404 sauf si `MEGGA_PAGE_DESIGN_SYSTEME=1`). `#voir-pp-<n>-<1440|390>` y montre un seul écran de l'onboarding à sa taille réelle, `?mode=graphite` en option.

## La correspondance avec l'onboarding (`--ob-*`)

Les rôles reprennent les noms de `console/src/app/onboarding.css` là où ils désignent le même rôle : l'onboarding se raccorde par `--ob-x: var(--ds-x)`.

| Rôle | CSS | Onboarding |
|---|---|---|
| fond/page | `--ds-fond` | `--ob-fond` |
| fond/carte | `--ds-carte` | `--ob-carte` |
| fond/champ | `--ds-champ` | |
| fond/survol | `--ds-survol` | `--ob-survol` |
| fond/place | `--ds-place` | `--ob-place` |
| fond/eteint | `--ds-eteint` | `--ob-eteint` |
| fond/selection | `--ds-choisi` | `--ob-choisi` |
| fond/action | `--ds-bouton` | `--ob-bouton` |
| fond/action-survol | `--ds-bouton-survol` | `--ob-bouton-survol` |
| fond/piste | `--ds-entete-fond` | `--ob-entete-fond` |
| fond/coche | `--ds-coche` | |
| texte/encre | `--ds-encre` | `--ob-encre` |
| texte/secondaire | `--ds-texte-2` | `--ob-texte-2` |
| texte/eteint | `--ds-texte-eteint` | `--ob-texte-eteint` |
| texte/sur-action | `--ds-sur-bouton` | |
| texte/sur-coche | `--ds-sur-coche` | |
| texte/lien-action | `--ds-bouton-texte` | |
| texte/erreur | `--ds-rouge-texte` | `--ob-rouge-texte` |
| trait/separateur | `--ds-separateur` | `--ob-separateur` |
| trait/defaut | `--ds-trait` | `--ob-trait` |
| trait/case | `--ds-trait-case` | `--ob-trait-case` |
| trait/selection | `--ds-trait-choisi` | |
| trait/focus | `--ds-focus` | |
| trait/erreur | `--ds-trait-erreur` | |
| pouce | `--ds-pouce` | `--ob-pouce` |
| agent/<teinte>/bulle, tuile, place, nom | `--ds-agent-<teinte>-bulle`… | |
| Dégradé/Rose lilas, Bleu eau, Pâle lilas | `--ds-rose`, `--ds-eau`, `--ds-lilas` | `--ob-rose`, `--ob-eau`, `--ob-lilas` |
| courbe/sortie, aller-retour, survol | `--ds-ease-out`, `--ds-ease-in-out`, `--ds-ease-survol` | `--ob-ease-out`, `--ob-ease-in-out`, `--ob-ease-survol` |

## Le mouvement

`composants.mouvement` porte le mouvement, au chemin `mouvement/<profil>/<mécanique>/<propriété>` : `--ds-mouvement-<profil>-<mécanique>-<propriété>` en CSS (`--ds-mouvement-onboarding-entree-duree`). Les durées et les courbes sont des alias de `--ds-duree-<n>` et `--ds-ease-<nom>` ; distances, échelles et seuils sont des valeurs brutes.

Un socle commun, puis trois profils :

| Profil | Contenu | Statut |
|---|---|---|
| `commun` | survol (200 ms), focus (un point, décalage de 2 px, jamais animé), champ actif | décidé le 20.12.2026 |
| `onboarding` | les valeurs de la pré-production telles quelles, mouvement réduit compris | relevé |
| `site` | les valeurs de la maquette du site telles quelles ; le site ignore `prefers-reduced-motion` (seul `?rm` coupe tout), sauf sur Contact, Spécialistes et Support | relevé |
| `logiciel` | court, interruptible, sans apparition au défilement ; reprend les durées et les courbes existantes | proposé, jeton par jeton |

Trois extensions s'y ajoutent. `com.megga.linear` donne à une courbe son tracé `linear()` : le générateur l'écrit dans un bloc `@supports (transition-timing-function: linear(0, 1))`, après le `cubic-bezier` qui reste en repli (`--ds-ease-ressort`, `--ds-ease-douce`). `com.megga.courbe-valeur` donne à une durée une courbe sans cubic-bezier, écrite à côté : `--ds-mouvement-site-caret-courbe: steps(1)`. `com.megga.variable` nomme la variable locale que la mécanique pose (`--d`, `--dl`, `--delay`, `--t`) ; le CSS la note en commentaire sans la déclarer, plusieurs jetons posant la même.

Le générateur écrit aussi `console/src/design/mouvement.json` : pour chaque mécanique (`profil/mécanique`), la liste de ses variables CSS. La page de référence le lit pour montrer chaque mécanique en mouvement, avec ses jetons, quand s'en servir et son comportement en mouvement réduit.
