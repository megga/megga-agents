# Bandeau MEGGA, guide d'intégration

28 novembre 2026, Thomas Taillefer ; mis à jour le 2 décembre 2026.

Le bandeau compact est validé et codé pour megga.sh. Ce guide donne la référence, les règles et la liste de contrôle pour le poser à l'identique sur les autres sites de MEGGA. Le code de référence est recopié dans [`reference/`](reference/) ; s'il change dans tombuilds1/shield#100, c'est elle qui fait foi.

## À ouvrir d'abord

| Quoi | Où | Ce qu'on y trouve |
| --- | --- | --- |
| La maquette | [Bandeau MEGGA](https://claude.ai/artifact/8DJLzvJpYq1fd1atWtBvhp) | Le rendu vu depuis chaque site, en FR et en EN, sur ordinateur et sur téléphone (réglage « Version : Bandeau compact ») |
| La référence React | [`reference/react/`](reference/react/), copiée de [tombuilds1/shield#100](https://github.com/tombuilds1/shield/pull/100) | `ecosystem.ts` (les adresses), `Ecosystem.tsx` (le composant), `ecosystem.css`, `contenu.ts` (les textes FR et EN), `Ecosystem.test.tsx`, et les dépendances `Logo.tsx`, `megga-logo.svg`, `typo.ts` |
| La référence statique | [`reference/statique/`](reference/statique/), écrite pour l'ancien megga.dev ([megga/shield#26](https://github.com/megga/shield/pull/26), fermée sans fusion) | `ecosystem.css` (jetons, police et règles, tout sous `.eco`, fond aligné sur `#101214`) et `bandeau.en.html`, le bloc tel qu'il était posé sur megga.dev |

## Ce que contient le bandeau

Le bandeau est le pied de page de chaque site : il ferme toutes les pages et ne reste jamais collé en bas de l'écran. Sur fond encre, une seule colonne alignée à gauche, de haut en bas :

1. **Marque et présentation** : le logotype MEGGA, lien vers megga.dev ; la phrase « MEGGA conçoit et exploite des logiciels pour l'ère de l'IA : preuve d'origine, agents, services. » ; puis « Contributor de la C2PA », précédé d'un pixel bleu.
2. **L'écosystème** : le libellé, puis les autres sites de MEGGA, chacun en nom court suivi de son domaine, par exemple « Agents megga.ai ».
3. **Nous suivre et contact**, sur une seule ligne serrée sous la précédente : « Nous suivre », les logos de YouTube, X, GitHub et Instagram, puis contact@megga.dev en bleu, calé à droite sur ordinateur.
4. **Légal**, après un espace de 48 px et un filet : « © 2026 MEGGA Inc. », les six liens légaux, et la bascule FR / EN à droite si le site existe dans les deux langues.

## Les règles communes

Un site ne se cite jamais lui-même, et tout le reste est identique d'un site à l'autre. La source de ces valeurs est [`reference/react/ecosystem.ts`](reference/react/ecosystem.ts).

| Élément | Règle |
| --- | --- |
| Ordre des sites | Toujours megga.dev, megga.sh, megga.ai, megga.io |
| Site courant | Absent de la ligne « L'écosystème » |
| Noms courts | FR : L'entreprise, Shield, Agents, Services. EN : The company, Shield, Agents, Services |
| Liens des sites | La racine du domaine (`https://megga.ai`), sans `/en` ni paramètre UTM |
| Contact | `mailto:contact@megga.dev?subject=` puis « Prise de contact depuis megga.ai » (EN : « Contact from megga.ai »), encodé |
| Réseaux | Dans cet ordre, nouvel onglet, `rel="noopener me"`, le nom du réseau en `aria-label` et en `title` |
| Langue | La bascule FR / EN seulement si le site a les deux langues ; elle mène à la page équivalente |
| Rendu | De vrais liens `<a href>` dans le HTML servi (rendu au build ou statique), jamais ajoutés par JavaScript après chargement |

Les adresses des réseaux et des pages légales :

| Lien | Adresse |
| --- | --- |
| YouTube | https://www.youtube.com/@meggainc/ |
| X | https://x.com/meggainc |
| GitHub | https://github.com/megga |
| Instagram | https://www.instagram.com/meggainc/ |
| Mentions légales | https://megga.dev/legal |
| Confidentialité | https://megga.dev/privacy |
| Cookies | https://megga.dev/privacy#cookies |
| Sécurité | https://megga.dev/security |
| État des services | https://shield.megga.sh/etat |
| Plan du site | https://megga.dev/sitemap |

## Les valeurs par site

megga.sh est codé et megga.io est en ligne avec le bandeau ; megga.ai reste à intégrer avec les valeurs ci-dessous. megga.dev garde son propre pied de page.

| Site | Clé `current` | Ligne « L'écosystème » | Objet du mail | Langues | État |
| --- | --- | --- | --- | --- | --- |
| megga.dev | `dev` | Shield, Agents, Services | Contact from megga.dev | EN et FR | Pas de bandeau : le nouveau site de la société (megga/shield#28) garde son pied de page, décision de Thomas du 2 décembre 2026 |
| megga.sh | `sh` | L'entreprise, Agents, Services | Prise de contact depuis megga.sh | FR et EN | Codé : tombuilds1/shield#100, pas encore fusionnée |
| megga.ai | `ai` | L'entreprise, Shield, Services | Prise de contact depuis megga.ai | À confirmer | À faire |
| megga.io | `io` | L'entreprise, Shield, Agents | Prise de contact depuis megga.io | FR et EN (`/en/`) | En ligne depuis le 27 novembre 2026 (tombuilds1/megga-io) |

Sur megga.dev, le logotype mène à `/` ; partout ailleurs, à `https://megga.dev`.

## Intégrer

Deux chemins selon la techno du site : reprendre le composant React de megga.sh, ou le HTML et la feuille de megga.dev.

### Site en React

1. Copier `reference/react/ecosystem.ts`, `Ecosystem.tsx` et `ecosystem.css`, avec leurs dépendances : `Logo.tsx` (qui importe `megga-logo.svg?raw` ; ajuster son chemin) et `typo.ts` (espaces fines du français). Les imports `@/content`, `@/ecosystem`, `@/lib/typo` et `@/styles/ecosystem.css` sont ceux de megga.sh : les adapter au site.
2. Ajouter la clé `ecosystem` au contenu de chaque langue, copiée de `contenu.ts`, avec le `mailSubject` du site.
3. Fournir les jetons `--mg-*` : importer `design/tokens.css` du Shield, ou les déclarer sur `.eco` comme le fait `reference/statique/ecosystem.css`.
4. Brancher `useContent()` et `useView()` sur les contextes du site. La bascule FR / EN reste sur la même page : l'adresse de la page courante vient de `chrome.pages` (la page dont l'`id` est la vue en cours), celle de l'autre langue de `chrome.views[vue].otherLangHref`. Un site sans vues peut passer ces deux adresses en props.
5. Poser le composant après `</main>` : `<Ecosystem current="ai" />`.
6. Reprendre `Ecosystem.test.tsx` : jamais le site courant, objet du mail, comptes, langue, aucun style en ligne.

### Site statique ou autre framework

1. Copier `reference/statique/ecosystem.css` : jetons, police et règles, tout est tenu sous `.eco`.
2. Copier `reference/statique/bandeau.en.html` (en anglais) ; pour le français, reprendre les textes de `reference/react/contenu.ts`.
3. L'adapter avec le tableau des valeurs par site : retirer le site courant, ajouter « The company megga.dev », changer l'objet du mail et le lien du logotype.
4. Si le site est bilingue, ajouter la bascule FR / EN et ses règles `.eco__lang`, qui sont dans `reference/react/ecosystem.css` (megga.dev n'en a pas).
5. Charger la feuille dans `<head>`, et Inter Tight en 400, 500 et 600.
6. Si le site a déjà un pied de page, voir avec Thomas : sur l'ancien megga.dev, le bandeau le remplaçait ; le nouveau megga.dev garde le sien.

### Pièges déjà rencontrés

- La politique de sécurité de megga.sh refuse les styles en ligne : aucun attribut `style=`.
- Un bouton flottant en bas à droite (retour en haut, chat) peut couvrir la ligne légale : megga.sh ajoute `calc(clamp(18px, 4vw, 40px) + 72px)` de marge sous le bandeau.
- Les styles globaux du site déteignent : liens soulignés, listes en retrait, espacement des lettres négatif sur megga.dev. Les neutraliser sous `.eco`, comme `reference/statique/ecosystem.css`.

## La DA à respecter

Le bandeau suit le design system du Shield (`design/tokens.css` de tombuilds1/shield, et le Figma MEGGA Inc., page Media Kit). Il reste sur l'encre sur toutes les pages.

| Élément | Valeur |
| --- | --- |
| Fond | `#101214` (`--mg-dark-bg`, `#222428` avant le 30 novembre 2026) |
| Filets | `#3e3f41` (`--mg-dark-line`), 1 px |
| Texte fort | `#ffffff` |
| Texte courant | `#d6d6d7` |
| Libellés, domaines, légal | `#9e9e9f` |
| Bleu : pixel C2PA, adresse de contact, soulignés au survol, focus | `#0080ff` |
| Police | Inter Tight 400, 500 et 600, jamais 700 ; `font-feature-settings: 'ss01', 'cv11'` |
| Tailles | 14 px pour le texte ; 13 px pour les libellés, les domaines et le légal ; logotype de 96 px de large |
| Espacements | 40 px en haut ; 16 px avant « L'écosystème » ; 2 px avant « Nous suivre » ; 48 px avant le filet du légal ; largeur utile 1 360 px ; marges `clamp(18px, 4vw, 40px)` |
| Libellés alignés | « L'écosystème » et « Nous suivre » sur 96 px de large, pour que sites et logos démarrent au même endroit |
| Logos des réseaux | 18 px dans une zone de clic de 32 px, `#d6d6d7`, blanc au survol |
| Focus | Contour bleu de 2 px, décalé de 3 px |

L'adresse de contact en bleu sur ce fond donne un contraste d'environ 4,9:1, au-dessus du seuil de 4,5:1 pour du texte de 14 px (4,1:1 sur l'ancien fond `#222428`).

## Avant de publier

À cocher pour chaque site, sur la page d'accueil et sur une page intérieure.

- [ ] Le site courant n'apparaît pas dans « L'écosystème », et les autres sont dans l'ordre .dev, .sh, .ai, .io
- [ ] Les liens sont dans le HTML servi : ils apparaissent avec JavaScript désactivé
- [ ] contact@megga.dev ouvre la messagerie avec l'objet qui nomme le site
- [ ] Les quatre logos mènent aux bons comptes, dans un nouvel onglet
- [ ] Les liens légaux répondent (voir les points ouverts pour « Plan du site » et « Cookies »)
- [ ] La bascule FR / EN, si le site est bilingue, mène à la page équivalente
- [ ] Rendu relu à 1 280 px et à 375 px, sans débordement horizontal
- [ ] Aucun bouton flottant ne couvre la ligne légale
- [ ] Aucun style du site n'entre dans le bandeau : liens non soulignés, listes sans retrait, espacement des lettres normal
- [ ] Le focus clavier est visible sur chaque lien
- [ ] Un seul pied de page par page

## Points ouverts

- tombuilds1/shield#100 (megga.sh) n'est pas encore fusionnée ; megga.sh se déploie ensuite à la main, avec le workflow `megga-site.yml`. megga/shield#26 (l'ancien megga.dev) est fermée : le nouveau site a repris ses pages légales, sans le bandeau.
- Deux liens légaux ne répondent plus depuis le nouveau megga.dev : « Plan du site » (`megga.dev/sitemap` donne 404 ; seul `sitemap.xml` existe) et « Cookies » (la page privacy n'a plus d'ancre `#cookies`). « État des services » (`shield.megga.sh/etat`) redirige vers `/status`.
- megga.ai mène à la connexion de la plateforme (`app.megga.ai/connexion`) et megga.io est en ligne avec le bandeau : les liens « Agents » et « Services » répondent.
- Les langues de megga.ai sont à confirmer : elles décident de la bascule FR / EN et de la langue du bandeau.
