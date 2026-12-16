# Fiche PDF : un document qu'Alix peut changer, et qui ne casse plus

Plan du 15.12.2026, à valider par Julien. L'étape 0 (le banc) et l'étape 1 (la mise en page sans page forcée,
par Typst) sont codées, pas encore fusionnées (16.12.2026).

## Le point de départ

Le 15.12, Greg reçoit la fiche de l'immeuble de Bellevue (réf. DFU2-FMF4). La page 3 est remplie au tiers. La page 4
porte deux lignes : Type et Surface du terrain. Il demande à Alix de les remonter et elle répond, à juste titre,
qu'elle ne peut pas. Greg essaie alors de raccourcir le texte dans la gestion, et ça ne change rien.

Trois faits l'expliquent :

- `fiche/src/pdf.js` ouvre toujours une nouvelle page pour le tableau des détails, même quand la page d'avant est
  presque vide.
- L'outil `fiche_pdf` d'Alix ne règle que les photos, la langue, la version et le prix. Pour une annonce du site, il
  reprend la description du site telle quelle : Alix ne peut changer ni le texte ni la mise en page de la fiche.
- L'annonce a été créée depuis la plaquette. La lecture du PDF rend chaque ligne comme un paragraphe, si bien que la
  description compte 29 paragraphes, sans intertitre ni liste. Les 12 lignes des prestations prennent chacune la place
  d'un paragraphe. Sur 214 annonces, 150 n'ont aucun intertitre ni aucune liste.

## Pourquoi on y revient chaque jour

Depuis le 16.11, une quarantaine de commits ont touché la fiche ou le texte d'Alix (`fiche/` et `packs/immobilier/` : fiche, lien,
rédaction, garde, annonces). Chacun corrige un cas : un caractère absent des polices, une photo perdue, un fait qui
saute à l'anonymisation, un lien qui donne trois photos. Le cas suivant arrive par un autre chemin, pour cinq raisons.

La fiche n'existe pas comme document. On la recompose à chaque envoi depuis la description du site et des règles
fixes. Une correction de Greg ou d'Alix ne peut donc vivre que dans la description du site, qu'elle change aussi.

La mise en page décide seule. L'ordre des blocs et les sauts de page sont écrits dans `pdf.js`. Une demande comme
« mets ça sur la page 3 » n'a aucun outil pour y répondre.

La structure du texte se perd en amont. `garde.blocs` ne reconnaît que `## ` et `- `. Ni la lecture d'une plaquette
ni celle d'une page web ne garde les intertitres et les listes de la source.

Personne ne regarde la fiche avant Greg. Le contrôle avant envoi vérifie que chaque texte attendu est là et dans
l'ordre. Il ne voit ni une page presque vide ni une ligne orpheline.

Rien ne mesure une correction sur l'ensemble des biens. Un changement de `pdf.js` se teste sur quelques fiches
d'essai. Le défaut sur les 213 autres se découvre chez Greg.

## Le principe

La fiche devient un document à elle, rangé avec le bien. C'est une suite de blocs : intertitre, paragraphe, liste,
tableau des détails, équipements, saut de page, puis les photos. Elle naît de l'annonce (ou de la plaquette, ou du
lien) la première fois. Ensuite, Alix et Greg la modifient bloc par bloc, et chaque envoi suivant repart de leurs
changements.

Le service de fiche dessine ce document et ne décide rien d'autre. Il ne fait aucun saut de page qu'on ne lui a pas
demandé et ne réordonne aucun bloc.

La description du site reste intacte. Quand une correction de la fiche vaut aussi pour le site, Alix le propose et
attend le oui de Greg.

## Les étapes

Chaque étape se livre, se relit et se déploie seule. On ne commence l'étape 1 qu'une fois le banc de l'étape 0 en
place.

### Étape 0. Le banc des fiches

Un script compose la fiche des 214 annonces, en français et en anglais, anonyme et de marque, plus une dizaine de
plaquettes et de liens reçus par Greg (copies gardées hors du dépôt, qui est public). Pour chaque fiche, il note le nombre de
pages, le remplissage de chaque page, les textes manquants, les blocs plus hauts qu'une page et la durée. Il garde
aussi l'image de douze fiches témoins.

Tout changement de `fiche/` ou de la lecture du texte passe ce banc dans la CI. Le rapport donne l'écart avec la
version en service : « 3 fiches gagnent une page, 0 perd un texte ».

Le banc mesure en même temps l'état actuel. On saura combien de fiches ont aujourd'hui une page presque vide, au lieu
de l'apprendre par Greg.

Le banc compare aussi deux moteurs (décision de Julien du 16.12). pdfme est un moteur de gabarits à cadres fixes, et
`pdf.js` refait à la main en 585 lignes ce qu'il faut pour un texte qui coule : lignes de base, intertitre gardé avec
la suite, lignes insécables. Typst (Apache 2.0) fait tout cela nativement. Sa version WebAssembly, typst.ts, dessine le
même document dans le navigateur, ce qui donnerait à l'éditeur de l'étape 5 un aperçu identique au PDF.

Un second compositeur, `fiche/src/typst/`, prend la même demande JSON que `composer.mjs` et rend un PDF. Les textes
entrent dans Typst comme données (un fichier JSON lu par le gabarit), jamais comme du balisage. Le banc compose les 214
fiches avec les deux moteurs et compare :

- les pages presque vides et les textes manquants, par le même contrôle pypdf ;
- la durée d'une fiche et la mémoire du processus ;
- le poids du PDF ;
- le rendu des 12 fiches témoins, côte à côte, jugé par Julien ;
- la taille du code de mise en page de chacun.

Le gestionnaire de PDF sera aussi vendu à d'autres clients (Julien, 16.12). Le banc compose donc aussi d'autres
documents avec les deux moteurs : devis ou facture sur plusieurs pages, rapport long avec sommaire, proposition
commerciale, contrat, documents en arabe et en chinois ou japonais, formulaire officiel à cases fixes. Il vérifie aussi
le PDF balisé (accessibilité) et le PDF/A.

Résultat (16.12) : sur les 856 fiches, Typst compose 413 fiches plus courtes et aucune plus longue, sans aucune page
qui aurait tenu sur la précédente (15 avec pdfme), en 0,5 s contre 2,5 s. Sur les 19 autres documents, il est 5 à 9
fois plus rapide, produit PDF/A-2b et PDF/UA-1, et compose le français mêlé d'arabe, que pdfme rend illisible.
Décision de Julien du 16.12 : Typst devient le moteur des documents. pdfme ne reste que pour un formulaire posé sur un
PDF existant, si un client en a besoin. Restent à prouver : la conformité par veraPDF (Java à installer, avec
l'accord de Julien), la couche texte de l'arabe dans Aperçu et Acrobat, une police CJK libre (Noto Sans CJK).

Si Typst l'emporte nettement, il remplace pdfme avant l'étape 1, et l'étape 1 s'écrit pour lui. Sinon pdfme reste et
le compositeur Typst est retiré. Le choix se fait sur le rapport du banc, et Julien tranche.

Agent : `megga-backend`, avec `megga-performance` pour les durées.

### Étape 1. Une mise en page sans page forcée

Dans `pdf.js`, le tableau des détails et les équipements suivent le texte sur la même page quand ils y tiennent. Chaque
ligne reste insécable, comme aujourd'hui. Seul un saut de page demandé dans la fiche ouvre une page.

Le service rend, avec le PDF, la carte de ses pages : quels blocs tombent sur quelle page, et quelle hauteur chaque
page utilise. Le contrôle avant envoi en tire une règle de plus. Une page de texte remplie à moins de 15 % alors que la
page d'avant avait la place est refusée, sauf si un saut de page la demande.

Bellevue passe alors de 9 pages à 8, et Type et Surface du terrain se retrouvent en page 3.

Après les relectures du 16.12, Julien a tranché : une page évitable ne bloque plus la fiche. Elle part, et le défaut se
note au journal de l'agent (alerte `fiche_defaut` de l'atelier), comme une mise en page que Typst n'a pas fait
converger. Un texte qui sort du bas de sa page, lui, refuse la fiche. Le rapport du banc n'est plus publié dans le résumé
de la CI, public pour ce dépôt.

Agent : `megga-backend`.

### Étape 2. Le document de fiche

Pour une annonce du site, la fiche s'enregistre avec l'annonce dans la gestion, en français et en anglais, sous un
champ `fiche` à part de `description`. Le socle expose sa lecture et son écriture, avec le même verrou de révision que
les autres écritures de la gestion : une modification de Greg et une d'Alix au même instant ne s'écrasent pas.

Pour un bien hors du site (plaquette, lien, photos reçues), la dernière fiche composée se garde dans l'état de la
conversation. « Enlève la page 4 » s'applique donc à la fiche qui vient de partir.

Une fiche jamais modifiée se recompose depuis l'annonce, comme aujourd'hui : rien ne change pour les 214 biens tant que
personne n'y touche.

Agents : `megga-backend` et `megga-base-donnees`.

### Étape 3. Les outils d'Alix

Alix reçoit deux outils.

`voir_fiche` montre la fiche bloc par bloc, chacun avec son numéro, son genre, son texte et la page où il tombe. Le
modèle voit ainsi ce que Greg voit : « bloc 31, tableau des détails, page 4 ».

`modifier_fiche` applique une ou plusieurs opérations, puis recompose et renvoie la fiche :

- remplacer le texte d'un bloc ;
- changer son genre (paragraphe en intertitre, lignes en liste) ;
- déplacer, supprimer ou ajouter un bloc ;
- poser ou retirer un saut de page ;
- ajouter, retirer ou renommer une ligne des détails ;
- changer l'ordre des photos, la couverture, retirer une photo.

Les filets restent : `verifier_anonyme` sur une fiche anonyme, le contrôle avant envoi et celui de la mise en page.
Quand un filet refuse, Alix dit ce qui bloque et ce qu'elle propose, avec les mots de Greg, jamais un identifiant.

La consigne change aussi. Elle ne dit plus « je ne peux pas déplacer » : Alix modifie, renvoie la fiche et demande si
la correction vaut aussi pour le site.

Agents : `megga-multi-agents` pour les outils, `megga-prompts` pour la consigne et un jeu d'essais tiré des demandes
réelles de Greg (« mets ça sur la page 3 », « enlève la page 4 », « mets un titre ici », « remonte la piscine »).

### Étape 4. La structure gardée à la source

Il y a trois changements.

1. La lecture d'une plaquette (`redaction.py`) et celle d'une page web (`lien.py`) rendent les intertitres en `## ` et
   les listes en `- `, mot pour mot.
2. `garde.blocs` reconnaît aussi les puces courantes (`•`, `–`, `*`, `1.`).
3. Pour les 150 annonces sans structure, Alix propose à Greg, une par une ou par lot, la même description découpée en
   intertitres et en listes. Les mots ne changent pas et rien ne s'enregistre sans son oui.

Agents : `megga-prompts` pour la lecture, `megga-backend` pour `garde.blocs`.

### Étape 5. Greg modifie la fiche dans la gestion

La fiche d'un bien a son propre éditeur à côté de l'aperçu PDF de la V2.5.0. Il montre les mêmes blocs que
`voir_fiche`, permet de les glisser, poser un saut de page ou changer un genre, et affiche l'aperçu à jour. Greg et
Alix écrivent dans le même document.

Agents : `megga-architecte-ux` pour le parcours, `megga-design-ui`, puis `megga-frontend`.

Étude des modèles et maquette (15.12), page gardée hors du dépôt. On y retient une vue de
pages à la Canva, les gestes de Notion (poignée, « Transformer en ») et PDF.js pour afficher les vraies pages. Les
éditeurs de PDF (Acrobat, Stirling-PDF, EmbedPDF) sont écartés parce qu'ils modifient le fichier composé.

### Après : l'anonymisation par le modèle

C'est la refonte décidée le 11.12, à reprendre sur cette base. La version anonyme devient une fiche à part, écrite par
le modèle à partir de la fiche de marque, avec `verifier_anonyme` en dernier filet. Elle se modifie avec les mêmes
outils.

## Ce qui ne bouge pas

Le contrôle avant envoi reste en pypdf. Le rendu passe à Typst (décision du 16.12) ; pdfme reste derrière
`MEGGA_FICHE_MOTEUR=pdfme` pour revenir en arrière, et compose encore les fiches qui contiennent de l'arabe. Les textes de Greg ne sont jamais réécrits sans son
accord. Aucun envoi à un client ne part sans Greg.

## Les relectures

Chaque étape passe `megga-relecture-code`. L'étape 2 passe aussi `megga-securite-appli`, parce qu'elle écrit dans les
données de la gestion. L'étape 5 passe `megga-finition-ui`. Avant chaque mise en ligne, `megga-preuves` vérifie sur le
banc.

## Décisions à prendre

1. La fiche à part de la description du site : une correction de la fiche ne touche le site que si Greg dit oui.
   Validé par Julien le 16.12.
2. L'éditeur de Greg (étape 5) en même temps que les outils d'Alix (étape 3). Les deux ne dépendent que du document
   de l'étape 2 et écrivent dans le même : ils peuvent avancer ensemble. Julien voit l'éditeur comme le changement
   qui compte le plus (15.12). Recommandé.
3. La reprise des 150 descriptions sans structure : par Alix bien par bien, à la demande, ou en un seul lot que Greg
   valide.
