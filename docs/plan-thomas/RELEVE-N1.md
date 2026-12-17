# Relevé du nettoyage N1

Relevé du 17.12.2026, sur `origin/main` au commit `abba6234`. Toile lue : la copie de `docs/maquettes/logiciel/` (version `1796562746-7e12`). Hors migration : `Pastille` (décidé le 17.12.2026) et `Mail-Attente`.

N1 ne part que quand chaque écran de l'« Ordre de migration » a l'issue « fusionnée » et que la rubrique « Mise en ligne vérifiée » porte une date. Ce relevé ne supprime rien : il prépare la liste.

Les recherches se lancent depuis la racine du dépôt, sur `origin/main` :

```
git grep -nE "<motif>" origin/main -- . ':!docs'
```

« Aucun appel » veut dire que cette recherche ne rend que le fichier lui-même. Les imports de composants et de `src/lib` ont été relevés par un script qui suit chaque `import` de `console/src`, `tests`, `e2e`, `scripts` et `amorce` ; les variables CSS et les clés de textes, par une recherche de chaque nom dans `console/src`. Seules les clés de premier niveau de `TC` et `T` ont été vérifiées.

## Ce que la toile couvre déjà

Pour mémoire, les écrans de `console/src/app/clone/` qui ont leur planche et ne sont donc pas dans ce relevé : la conversation (`(logiciel)/page.tsx`, `Main`, `Logiciel`), `a-valider` (`A-valider`), `journal` (`Journal`), `apprendre` (`Apprendre`), `marketplace` (`Marketplace`), `reglages` et ses sections general, portrait, autonomie, applications, confidentialite, compte, utilisation, forfait, aide (`Reglages`, `Applications`), `a-bientot` (`Deconnexion`), `essai` (`O7c-Essai-Offres`), `inscription` (`O4-Creation`, `O4b-Presque`), `premiers-pas` (`O1` à `O8`), `securite/premiere` (`O6-Securite`), et `src/app/connexion/` (`O1-Connexion`, `O2-Code`, `O3-Oubli`). Ils changeront à leur migration ; ce qu'ils laissent derrière eux se relèvera à nouveau avant N1.

## 1. Sans appel : part à N1

Les anciennes adresses du logiciel ne sont plus que des renvois vers Réglages, Apprendre ou À valider. Aucune n'a de planche.

| Élément | Recherche | Résultat |
|---|---|---|
| `console/src/app/clone/(logiciel)/aide/page.tsx` (renvoi vers `/clone/reglages/aide`) | `/clone/aide([\"'\`?#]\|$)` | aucun appel |
| `console/src/app/clone/(logiciel)/utilisation/page.tsx` (renvoi vers `/clone/reglages/utilisation`) | `/clone/utilisation([\"'\`?#]\|$)` | aucun appel |
| `console/src/app/clone/(logiciel)/questions/page.tsx` (renvoi vers `/clone/apprendre`) | `/clone/questions([\"'\`?#]\|$)` | aucun appel (les résultats sont `/api/clone/questions`, qui reste) |
| `console/src/app/clone/(logiciel)/brouillons/page.tsx` (renvoi vers `/clone/a-valider`) | `/clone/brouillons([\"'\`?#]\|$)` | aucun appel (les résultats sont `/api/clone/brouillons`, qui reste) |
| `console/src/app/clone/(logiciel)/securite/adresse/page.tsx` (renvoi vers `/clone/reglages/compte/adresse`) | `/clone/securite/adresse` | aucun appel dans le code ; `console/README.md:43` la cite, à corriger dans la même PR |
| `console/src/app/clone/(logiciel)/portrait/page.tsx` (renvoi vers `/clone/reglages/portrait`) | `/clone/portrait([\"'\`?#]\|$)` | seulement l'essai `console/e2e/clone.spec.ts:145`, à pointer vers `/clone/reglages/portrait` |
| `console/src/app/clone/(logiciel)/jeu/page.tsx` (renvoi vers `/clone/apprendre`) | `/clone/jeu([\"'\`?#]\|$)` | seulement l'essai `console/e2e/clone-apprendre.spec.ts:85` |
| `console/src/app/clone/(logiciel)/sources/page.tsx` (renvoi vers `/clone/reglages/applications/gmail`) | `/clone/sources([\"'\`?#]\|$)` | seulement l'essai `console/e2e/clone-c3.spec.ts:72` |
| `console/src/app/clone/(logiciel)/autonomie/page.tsx` (renvoi vers `/clone/reglages/autonomie`) | `/clone/autonomie([\"'\`?#]\|$)` | seulement des essais : `console/e2e/clone-a-valider-menu.spec.ts:69`, `clone-c4.spec.ts:77`, `clone-journal-voir.spec.ts:82`, `clone-plancher.spec.ts:77`, `clone-securite.spec.ts:153` |
| Texte `TC.securiteTitre` (`console/src/lib/textes-clone.ts:142`) | `securiteTitre` | aucun appel |
| Texte `TC.avecAppli` (`console/src/lib/textes-clone.ts:143`) | `avecAppli` | aucun appel |
| Texte `TC.compteBranche` (`console/src/lib/textes-clone.ts:300`) | `compteBranche` | aucun appel |
| Texte `TC.aucuneQuestion` (`console/src/lib/textes-clone.ts:381`) | `aucuneQuestion` | aucun appel |
| Texte `T.choisirMetier` (`console/src/lib/textes.ts:79`) | `choisirMetier` | aucun appel |
| Variable `--c-pastille-survol` (`console/src/app/globals.css:757`, `:859`, `:909`) | `pastille-survol` | définie trois fois, jamais lue |
| Variable `--c-mix-pastille-survol` (`console/src/app/globals.css:758`, `:860`, `:910`) | `mix-pastille-survol` | définie trois fois, jamais lue |
| Variable `--c-voile-fort` (`console/src/app/globals.css:749`, `:852`, `:902`) | `voile-fort` | définie trois fois, jamais lue |
| Variable `--shadow-doux` (`console/src/app/globals.css:138`) | `shadow-doux` | aucun appel |

Les essais cités vont dans la même PR que la suppression : réécrits vers la nouvelle adresse, ou retirés s'ils ne testaient que le renvoi.

## 2. Encore appelé par un écran à migrer

| Élément | Appelé par | Part après |
|---|---|---|
| Import de `CheckIcon` de `lucide-react` dans le logiciel | `console/src/app/clone/(logiciel)/gestes.tsx:3` | la migration de `Main` (icônes Font Awesome 6 Solid, décision du 04.12.2026) |
| Import de `CheckIcon` de `lucide-react` à l'inscription | `console/src/app/clone/inscription/formulaire.tsx:3` | la migration de `O4-Creation` |

La dépendance `lucide-react` elle-même reste : voir la section 3.

## 3. Doute : reste

| Élément | Raison |
|---|---|
| `console/src/app/clone/(logiciel)/comptes/page.tsx` (renvoi vers `/clone/reglages/applications`, avec la requête) | Seuls les essais l'appellent (`console/e2e/clone-apprendre.spec.ts:71`, `clone-c3.spec.ts:80`, `clone-c42.spec.ts:78`, `clone-c42c.spec.ts:77`, `clone.spec.ts:135`), mais il recopie la requête : c'était une adresse de retour d'une connexion d'application. Une adresse de retour déclarée hors du dépôt peut encore y mener. |
| `console/src/app/clone/(logiciel)/securite/page.tsx` (renvoi vers `/clone/reglages/compte`, avec la requête) | Même raison ; appelé par cinq essais (`console/e2e/clone-activite.spec.ts:76`, `clone-adresse.spec.ts:68`, `clone-compte-onglet.spec.ts:93` et `:132`, `clone-page-securite.spec.ts:90`) et cité par `console/README.md:30`. |
| `console/src/app/clone/(logiciel)/securite/activite/page.tsx` (renvoi vers `/clone/reglages/compte/activite`) | Lien des e-mails de sécurité : `console/src/lib/courriel-modele.ts:27` (`lienActivite`), `clone/test/courriels-exemples.ts:6`. Les e-mails déjà envoyés le gardent. |
| `console/src/app/clone/parrainage/` (`page.tsx`, `ecran.tsx`) et `console/src/app/api/clone/parrainage/route.ts` | Pas de planche à part (le parrainage vit dans `Reglages`, Forfait), mais les e-mails du clone y mènent : `clone/src/titulaire/courriels.ts:14` (`ECRANS.parrainage`), essais `clone/test/parrainage.test.ts:118` et `:204`. À trancher : changer le lien des e-mails vers `/clone/reglages/forfait`, puis retirer l'écran. |
| `console/src/app/clone/accord/` (`page.tsx`, `retour.tsx`) | Pas de planche, mais c'est l'adresse de retour des accords d'application posée dans `clone/relais/wrangler.jsonc:25` (`ACCORD_RETOUR`). Nécessaire tant que le relais l'utilise. |
| `console/src/app/clone/error.tsx`, `(logiciel)/error.tsx`, `(logiciel)/loading.tsx`, `(logiciel)/not-found.tsx` | Pas de planche, mais Next.js les appelle de lui-même. La toile ne dessine pas ces états. |
| `console/src/app/clone/(logiciel)/icon.svg`, `icon.ico` | Icône de l'onglet, servie par Next.js sans appel dans le code. |
| Le rouge des anciens boutons : `--accent: #e03e2a` (`console/src/app/globals.css:25`), repris par `--color-marque` (`:122`) et `--primary`, `--destructive` (`:80`, `:86`) | Encore lu par `bg-marque` dans l'espace entreprise et le studio : `console/src/components/console/reglages.tsx:64` et `:118`, `accueil.tsx:203`, `accueil-cartes.tsx:174` et `:185`. Ni le logiciel du clone ni la console de MEGGA ne le voient (ils redéfinissent `--accent`). Part avec ces écrans, qui ne sont pas dans la toile du logiciel. |
| Le sombre « Nuit douce » (`console/src/app/globals.css:48`, `data-theme="douce"`) | Posé par `console/src/components/console/studio.tsx` et `tete.tsx` : même cas que le rouge. |
| L'espace entreprise `console/src/app/accueil/[client]/` et ses routes `console/src/app/api/accueil/[client]/` ; le studio `console/src/components/console/` (appelé par `console/src/app/page.tsx:3`) ; `console/src/app/api/agents/` ; `console/src/app/api/copilotkit/` | En service pour les entreprises, sans planche dans la toile du logiciel. Hors N1 tant que Julien n'a pas dit ce qu'ils deviennent. |
| Dépendance `lucide-react` (`console/package.json`) | Encore importée par l'admin (`console/src/components/admin/rail.tsx:3`), le studio (`console/src/components/console/rail-espace.tsx:3`) et shadcn (`console/src/components/ui/dialog.tsx:8`, `dropdown-menu.tsx:6`, `context-menu.tsx:6`). |
| Composants de l'admin sans aucun import : `console/src/components/admin/bento.tsx`, `carte.tsx`, `gestes-parrainage.tsx`, `parrainages.tsx`, `population.tsx` ; et seulement importés par un essai : `console/src/components/admin/barres.tsx` (`console/tests/admin/comptes-page.test.ts`), `console/src/lib/admin/analyses.ts` (`console/tests/admin/analyses.test.ts`) | Morts d'après le script, mais ils relèvent de la toile Console MEGGA, pas de celle du logiciel. À donner à une tâche à part. |
| Classes CSS `etat-bon`, `etat-ecart`, `etat-silence`, `kd-compte` (`console/src/app/globals.css`, `admin.css`) | Aucun appel littéral, mais les noms d'état se composent à l'exécution dans l'admin (`console/src/app/admin/(espace)/journal/moteur.tsx`, `console/src/components/admin/dossiers.tsx`). |
| Logos `console/public/logos/hugging_face.svg` et `chargebee.svg` | Aucun nom littéral dans `console/src`, mais les logos se lisent par l'identifiant de l'application (`console/src/app/clone/(logiciel)/comptes/outils.tsx:185`), qui vient du catalogue du clone. |
| Clés de textes imbriquées de `TC` et `T` | Non vérifiées par ce relevé (seules les clés de premier niveau l'ont été). |

## 4. Routes du clone que plus rien n'appellerait après N1

La section 1 ne retire que des renvois, des textes et des variables : aucune route du clone ne perd son dernier appel.

Une seule route tombe si le doute sur le parrainage se tranche par le retrait de `console/src/app/clone/parrainage/` :

| Route du clone | Seul appel aujourd'hui |
|---|---|
| `POST /parrainage/code` de l'instance du titulaire (`clone/src/porte/parrainage.ts`) | `console/src/app/api/clone/parrainage/route.ts:33`, appelée par `console/src/app/clone/parrainage/ecran.tsx:104` |

`GET /parrainage` reste : Réglages, Forfait le lit (`console/src/app/clone/(logiciel)/reglages/forfait.tsx:143`). La route de l'admin `/api/admin/clones/parrainage/code` n'est pas concernée.

Les retours d'accord (`/api/clone/accord`, `/api/clone/google`, `/api/clone/microsoft`, `/api/clone/apple`) n'ont aucun appel dans `console/src` : ils sont appelés de l'extérieur et restent.
