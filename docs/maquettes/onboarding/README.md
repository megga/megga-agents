# Maquette de l'onboarding du clone

Prototype cliquable de l'onboarding du clone, juste après l'inscription sur app.megga.ai, en mode sombre Graphite.
C'est la référence visuelle validée par Julien le 26.11.2026 sur la toile « Onboarding du clone »
(https://claude.ai/artifact/9NykGTuvLXEBi9gH66WpYa, page « Onboarding, avant le logiciel »). Elle n'est pas servie en ligne.

## Ouvrir

```bash
cd docs/maquettes && python3 -m http.server 8000
```

Puis ouvrir http://localhost:8000/onboarding/, ou partir de l'inscription sur http://localhost:8000/connexion/#inscription : après la création du compte et la double authentification, on arrive ici. Le bouton « Écrans », en haut à droite, mène à chaque écran et change de mascotte (ou passe à « Sa propre photo »).

## Ce qu'elle contient

- 9 écrans : choisir son clone, une photo de vous, que faites-vous dans la vie, ce que vous ne voulez plus faire, vos outils, comment vous écrivez, ce qu'il ne doit jamais faire seul, le clone se construit, votre clone est prêt.
- Les huit mascottes (Nilo, Mimo, Lumo, Brio, Kumo, Tilo, Ouma, Zéphi), chacune avec sa scène sur chaque écran, posée en relief sur le bord de la carte.
- Avec sa propre photo (choisie dans la galerie, avec aperçu et confirmation), aucune mascotte : la photo apparaît aux deux derniers écrans.
- Les outils choisis à « Vos outils » sont repris jusqu'au dernier écran.

## Une seule page pour tous les écrans

La page s'adapte à toutes les tailles, du petit téléphone (320 × 568) au grand écran (1920 × 1080), et l'écran ne grandit jamais.

- Les scènes sont placées pour une carte de 560 de large (la table `T` dans `index.html`). Ailleurs, `placer()` multiplie toutes les mesures par un facteur `k` : la ligne du rebord de l'image reste sur le bord haut de la carte.
- `k` est le plus petit de deux rapports : la largeur de la carte sur 560, et la place libre en hauteur au-dessus de la carte. La mascotte n'est donc jamais trop grande, ni sur un petit téléphone, ni sur un écran large mais bas.
- Quelques scènes ont un réglage propre aux écrans étroits (`tel`), quand celui de l'ordinateur ne tient pas : Zéphi à côté de la carte pour « … se construit », la queue de Zéphi pour « Que faites-vous dans la vie ? ».
- Sur les écrans bas, les listes et les zones de texte se resserrent avec la hauteur et défilent à l'intérieur. Au dernier écran, la mascotte passe à côté du titre.

Vérifié pour chaque mascotte, sa propre photo et chaque écran, aux tailles 320 × 568, 360 × 640, 375 × 667, 375 × 812, 390 × 844, 412 × 915, 430 × 932, 768 × 1024, 1024 × 768, 1280 × 720, 1280 × 820, 1440 × 900 et 1920 × 1080 : rien ne déborde, aucune mascotte ne sort de l'écran.

## Fichiers

- `index.html` : la page entière, sans dépendance à installer (police Poppins chargée depuis Google Fonts).
- `scenes/` : les scènes détourées, en WebP, nommées `<mascotte>-<écran>.webp` (écrans 2 à 8).
- `profils/` : les photos de profil du premier écran.
- `interface/` : le logo, les icônes, les deux planches de logos des intégrations et leur liste (`integrations.json`).
